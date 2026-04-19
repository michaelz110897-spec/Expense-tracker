# Receipt Tracker

Snap a photo of any receipt and automatically extract the details with AI, then save them — plus a photo link — directly into a Google Sheet.

## How it works

1. **Capture** — take a photo with your phone camera or upload an image
2. **Analyze** — Claude Vision reads the receipt and extracts date, merchant, total, items, tax, tip, currency, category, and payment method
3. **Review** — edit any field before saving
4. **Save** — one tap uploads the photo to Google Drive and appends a row to your chosen Google Sheet

## Setup

### 1. Prerequisites

- [Node.js](https://nodejs.org) v18 or later
- An [Anthropic API key](https://console.anthropic.com)
- A Google Cloud project with **Google Sheets API** and **Google Drive API** enabled

### 2. Google Service Account

1. Go to [Google Cloud Console](https://console.cloud.google.com) → IAM & Admin → Service Accounts
2. Create a new service account (any name)
3. Click the account → **Keys** tab → **Add Key** → **JSON** → download the file
4. Rename it `google-service-account.json` and place it in the project root
5. **Share your Google Sheet** with the service account's email address (found in the JSON as `client_email`) — give it **Editor** access

### 3. Environment

```bash
cp .env.example .env
# Edit .env and fill in your ANTHROPIC_API_KEY
```

### 4. Install & run

```bash
npm install
npm start
```

Open [http://localhost:3000](http://localhost:3000) in your browser (or on your phone on the same network).

## Google Sheet structure

The app automatically creates headers on first use:

| Date | Merchant | Category | Total | Currency | Tax | Tip | Items | Payment Method | Receipt Photo | Added At |

The **Receipt Photo** column contains a clickable `HYPERLINK` formula linking to the uploaded image on Google Drive.

## Environment variables

| Variable | Description |
|---|---|
| `ANTHROPIC_API_KEY` | Your Anthropic API key |
| `GOOGLE_SERVICE_ACCOUNT_KEY_PATH` | Path to your service account JSON (default: `./google-service-account.json`) |
| `PORT` | Server port (default: `3000`) |

## Mobile use

The app is mobile-first. To use it on your phone:

1. Find your computer's local IP address (e.g. `192.168.1.10`)
2. Open `http://192.168.1.10:3000` in your phone's browser
3. Use **Take Photo** to open the camera directly
