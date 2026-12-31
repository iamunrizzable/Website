// The Wild Marks app's public privacy and support pages, linked from its App
// Store listing. Apple has to be able to open them from anywhere, so they are
// plain HTML with no script and sit outside DeviceGate (Tyler approved this).
// The CSP in proxy.js blocks inline styles, so the look is in a file.
export function wildMarksPage(title, body) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#1c120c">
<title>${title} | Wild Marks</title>
<link rel="icon" href="/wild-marks/icon.png">
<link rel="stylesheet" href="/wild-marks/page.css">
</head>
<body>
<header><img src="/wild-marks/icon.png" alt="" width="64" height="64"><h1>${title}</h1></header>
<main>
${body}
</main>
<footer><a href="/wild-marks/privacy">Privacy policy</a><a href="/wild-marks/support">Support</a></footer>
</body>
</html>`;
  return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
