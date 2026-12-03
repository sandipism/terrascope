/* TerraScope · small shared helpers. No dependencies. */
(function (TS) {
  'use strict';

  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, ch => ESC[ch]);
  }

  function slugify(value) {
    return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';
  }

  function delay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function downloadFile(filename, content, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function formatDateTime(date) {
    return new Date(date).toLocaleString('en-GB', {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
  }

  function reportId(date = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
    return `TS-${stamp}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  TS.util = { escapeHtml, slugify, delay, downloadFile, formatDateTime, reportId };
})(window.TerraScope = window.TerraScope || {});
