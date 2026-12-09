const target = document.getElementById('verification');
const code = new URLSearchParams(location.search).get('code') ||
  location.pathname.split('/').filter(Boolean).pop();

fetch(`/api/certificates/verify/${encodeURIComponent(code)}`)
  .then(async response => {
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Certificate could not be verified');
    target.innerHTML = `<p class="notice success">This certificate is valid.</p>
      <h2>${escapeHtml(data.certificate.student_name)}</h2>
      <p>Course: ${escapeHtml(data.certificate.course_title)}</p>
      <p>Issued: ${new Date(data.certificate.issued_at).toLocaleDateString()}</p>
      <p>Certificate ID: <code>${escapeHtml(data.certificate.certificate_code)}</code></p>`;
  })
  .catch(error => {
    target.textContent = error.message;
    target.className = 'notice error';
  });

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
}
