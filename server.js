require('dotenv').config();
const express = require('express');
const multer = require('multer');
const Anthropic = require('@anthropic-ai/sdk');
const { google } = require('googleapis');
const { Readable } = require('stream');

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('image/')) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  }
});

app.use(express.json());
app.use(express.static('public'));

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

function getGoogleAuth() {
  const keyPath = process.env.GOOGLE_SERVICE_ACCOUNT_KEY_PATH || './google-service-account.json';
  return new google.auth.GoogleAuth({
    keyFile: keyPath,
    scopes: [
      'https://www.googleapis.com/auth/spreadsheets',
      'https://www.googleapis.com/auth/drive.file'
    ]
  });
}

async function analyzeReceipt(imageBase64, mimeType) {
  const validMimeTypes = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
  const safeMime = validMimeTypes.includes(mimeType) ? mimeType : 'image/jpeg';

  const model = process.env.CLAUDE_MODEL || 'claude-opus-4-7';
  const message = await anthropic.messages.create({
    model,
    max_tokens: 1024,
    messages: [{
      role: 'user',
      content: [
        {
          type: 'image',
          source: { type: 'base64', media_type: safeMime, data: imageBase64 }
        },
        {
          type: 'text',
          text: `Analyze this receipt image and extract the information as a JSON object with exactly these keys:
{
  "date": "date of purchase in YYYY-MM-DD format, empty string if not found",
  "merchant": "store or business name",
  "category": "one of: Food & Dining, Groceries, Transportation, Shopping, Entertainment, Healthcare, Utilities, Travel, Other",
  "total": "total amount as a number string without currency symbol, e.g. 24.99",
  "currency": "3-letter ISO currency code, e.g. USD, GBP, EUR",
  "tax": "tax amount as a number string, empty string if not shown",
  "tip": "tip amount as a number string, empty string if not shown",
  "items": "brief comma-separated list of the main items purchased",
  "payment_method": "one of: Cash, Credit Card, Debit Card, or empty string if not shown",
  "notes": "any other useful details such as receipt number or address"
}

Return ONLY the raw JSON object. No markdown fences, no explanation, no extra text.`
        }
      ]
    }]
  });

  const text = message.content[0].text.trim();
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new Error('Could not parse receipt details from the image. Try a clearer photo with better lighting.');
  }
}

async function uploadToGoogleDrive(auth, imageBuffer, filename, mimeType) {
  const drive = google.drive({ version: 'v3', auth });

  const stream = new Readable();
  stream.push(imageBuffer);
  stream.push(null);

  const file = await drive.files.create({
    requestBody: { name: filename, mimeType },
    media: { mimeType, body: stream },
    fields: 'id, webViewLink'
  });

  await drive.permissions.create({
    fileId: file.data.id,
    requestBody: { role: 'reader', type: 'anyone' }
  });

  // Return direct-view URL for use in =IMAGE() formula
  const imageUrl = `https://drive.google.com/uc?export=view&id=${file.data.id}`;
  return { viewLink: file.data.webViewLink, imageUrl, fileId: file.data.id };
}

async function ensureHeaders(sheets, spreadsheetId) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId,
    range: 'A1:K1'
  });
  if (!res.data.values || res.data.values.length === 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId,
      range: 'A1:K1',
      valueInputOption: 'RAW',
      requestBody: {
        values: [[
          'Date', 'Merchant', 'Category', 'Total', 'Currency',
          'Tax', 'Tip', 'Items', 'Payment Method', 'Receipt Photo', 'Added At'
        ]]
      }
    });
  }
}

async function appendToSheets(auth, spreadsheetId, data, photoInfo) {
  const sheets = google.sheets({ version: 'v4', auth });
  await ensureHeaders(sheets, spreadsheetId);

  const photoCell = photoInfo
    ? `=HYPERLINK("${photoInfo.viewLink}","View Receipt")`
    : '';

  await sheets.spreadsheets.values.append({
    spreadsheetId,
    range: 'A:K',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [[
        data.date || '',
        data.merchant || '',
        data.category || '',
        data.total ? parseFloat(data.total) : '',
        data.currency || '',
        data.tax ? parseFloat(data.tax) : '',
        data.tip ? parseFloat(data.tip) : '',
        data.items || '',
        data.payment_method || '',
        photoCell,
        new Date().toISOString()
      ]]
    }
  });
}

// ── Routes ────────────────────────────────────────────────────────────────────

app.post('/api/analyze', upload.single('receipt'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No image provided' });
    const imageBase64 = req.file.buffer.toString('base64');
    const data = await analyzeReceipt(imageBase64, req.file.mimetype);
    res.json(data);
  } catch (err) {
    console.error('Analyze error:', err);
    res.status(500).json({ error: err.message || 'Failed to analyze receipt' });
  }
});

app.post('/api/save', upload.single('receipt'), async (req, res) => {
  try {
    const { spreadsheetId, receiptData } = req.body;
    if (!spreadsheetId) return res.status(400).json({ error: 'No spreadsheet ID provided' });

    const data = JSON.parse(receiptData);
    const auth = getGoogleAuth();

    let photoInfo = null;
    if (req.file) {
      const ts = Date.now();
      const ext = (req.file.originalname || 'receipt.jpg').split('.').pop();
      photoInfo = await uploadToGoogleDrive(
        auth,
        req.file.buffer,
        `receipt_${ts}.${ext}`,
        req.file.mimetype
      );
    }

    await appendToSheets(auth, spreadsheetId, data, photoInfo);
    res.json({ success: true, photoViewLink: photoInfo?.viewLink || null });
  } catch (err) {
    console.error('Save error:', err);
    res.status(500).json({ error: err.message || 'Failed to save to Google Sheets' });
  }
});

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Receipt Tracker → http://localhost:${PORT}`));
