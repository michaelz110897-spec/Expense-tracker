(() => {
  // ── State ──────────────────────────────────────────────────────────────────
  let currentFile = null;

  // ── DOM refs ───────────────────────────────────────────────────────────────
  const sheetIdInput   = document.getElementById('sheet-id');
  const cameraBtn      = document.getElementById('camera-btn');
  const uploadBtn      = document.getElementById('upload-btn');
  const cameraInput    = document.getElementById('camera-input');
  const uploadInput    = document.getElementById('upload-input');
  const previewArea    = document.getElementById('preview-area');
  const previewImg     = document.getElementById('preview-img');
  const previewHolder  = document.getElementById('preview-placeholder');
  const analyzeCard    = document.getElementById('analyze-card');
  const analyzeBtn     = document.getElementById('analyze-btn');
  const analyzeLoader  = document.getElementById('analyze-loader');
  const resultsCard    = document.getElementById('results-card');
  const receiptForm    = document.getElementById('receipt-form');
  const saveBtn        = document.getElementById('save-btn');
  const saveLoader     = document.getElementById('save-loader');
  const toast          = document.getElementById('toast');

  // ── Persist sheet ID ───────────────────────────────────────────────────────
  const savedSheetId = localStorage.getItem('sheetId');
  if (savedSheetId) sheetIdInput.value = savedSheetId;
  sheetIdInput.addEventListener('input', () => {
    localStorage.setItem('sheetId', sheetIdInput.value.trim());
  });

  // ── Photo handling ─────────────────────────────────────────────────────────
  cameraBtn.addEventListener('click', () => cameraInput.click());
  uploadBtn.addEventListener('click', () => uploadInput.click());

  cameraInput.addEventListener('change', (e) => handleFile(e.target.files[0]));
  uploadInput.addEventListener('change', (e) => handleFile(e.target.files[0]));

  function handleFile(file) {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) {
      showToast('Image is too large (max 20 MB). Please use a smaller photo.', 'error');
      return;
    }
    currentFile = file;

    const reader = new FileReader();
    reader.onload = (e) => {
      previewImg.src = e.target.result;
      previewImg.classList.remove('hidden');
      previewHolder.classList.add('hidden');
      previewArea.classList.add('has-photo');
    };
    reader.readAsDataURL(file);

    analyzeCard.classList.remove('hidden');
    resultsCard.classList.add('hidden');

    // Reset file inputs so the same file can be re-selected if needed
    cameraInput.value = '';
    uploadInput.value = '';
  }

  // ── Analyze ────────────────────────────────────────────────────────────────
  analyzeBtn.addEventListener('click', async () => {
    if (!currentFile) return showToast('Please select a receipt photo first.', 'error');

    setLoading(analyzeBtn, analyzeLoader, true);

    try {
      const formData = new FormData();
      formData.append('receipt', currentFile);

      const res = await fetch('/api/analyze', { method: 'POST', body: formData });
      const json = await res.json();

      if (!res.ok) throw new Error(json.error || 'Analysis failed');

      populateForm(json);
      resultsCard.classList.remove('hidden');
      resultsCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(analyzeBtn, analyzeLoader, false);
    }
  });

  // ── Populate form ──────────────────────────────────────────────────────────
  function populateForm(data) {
    setValue('f-date', data.date || '');
    setValue('f-merchant', data.merchant || '');
    setSelect('f-category', data.category || '');
    setSelect('f-payment', data.payment_method || '');
    setValue('f-total', data.total || '');
    setSelect('f-currency', data.currency || '');
    setValue('f-tax', data.tax || '');
    setValue('f-tip', data.tip || '');
    setValue('f-items', data.items || '');
    setValue('f-notes', data.notes || '');
  }

  function setValue(id, val) {
    const el = document.getElementById(id);
    if (el) el.value = val;
  }

  function setSelect(id, val) {
    const el = document.getElementById(id);
    if (!el) return;
    // Try exact match first, then case-insensitive
    for (const opt of el.options) {
      if (opt.value === val || opt.text === val) { el.value = opt.value; return; }
    }
    for (const opt of el.options) {
      if (opt.text.toLowerCase() === val.toLowerCase()) { el.value = opt.value; return; }
    }
  }

  // ── Save ───────────────────────────────────────────────────────────────────
  saveBtn.addEventListener('click', async () => {
    const sheetId = sheetIdInput.value.trim();
    if (!sheetId) {
      sheetIdInput.focus();
      showToast('Please enter your Google Sheet ID first.', 'error');
      return;
    }
    if (!currentFile) {
      showToast('Receipt photo is missing. Please re-select.', 'error');
      return;
    }

    const formData = buildFormData(sheetId);
    setLoading(saveBtn, saveLoader, true);

    try {
      const res = await fetch('/api/save', { method: 'POST', body: formData });
      const json = await res.json();

      if (!res.ok) throw new Error(json.error || 'Save failed');

      showToast('Saved to Google Sheets!', 'success');
      resetAfterSave();
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setLoading(saveBtn, saveLoader, false);
    }
  });

  function buildFormData(sheetId) {
    const fd = new FormData();
    fd.append('receipt', currentFile);
    fd.append('spreadsheetId', sheetId);

    const data = {};
    const fields = ['date','merchant','category','payment_method','total','currency','tax','tip','items','notes'];
    fields.forEach(name => {
      const el = receiptForm.querySelector(`[name="${name}"]`);
      if (el) data[name] = el.value;
    });
    fd.append('receiptData', JSON.stringify(data));
    return fd;
  }

  function resetAfterSave() {
    currentFile = null;
    previewImg.src = '';
    previewImg.classList.add('hidden');
    previewHolder.classList.remove('hidden');
    previewArea.classList.remove('has-photo');
    analyzeCard.classList.add('hidden');
    resultsCard.classList.add('hidden');
    receiptForm.reset();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ── Helpers ────────────────────────────────────────────────────────────────
  function setLoading(btn, loaderEl, loading) {
    btn.disabled = loading;
    btn.classList.toggle('hidden', loading);
    loaderEl.classList.toggle('hidden', !loading);
  }

  let toastTimer = null;
  function showToast(message, type = '') {
    toast.textContent = message;
    toast.className = 'toast show' + (type ? ` ${type}` : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, type === 'error' ? 4000 : 3000);
  }
})();
