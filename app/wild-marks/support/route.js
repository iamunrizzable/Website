import { wildMarksPage } from '@/lib/wild-marks-page';

export function GET() {
  return wildMarksPage('Wild Marks support', `
<p>Need help with the game? Email the Wild Marks team at <a href="mailto:wildmarksdev@gmail.com">wildmarksdev@gmail.com</a>. Include your player name and what happened, but never your password.</p>
<h2>I can’t log in</h2>
<p>New accounts need to be verified first. Open the link in the email we sent you, then log in. Check your spam folder if you don’t see it.</p>
<p>If you forgot your password, tap Forgot password on the login screen and enter your account email. If an account uses that address, you’ll receive a reset link.</p>
<h2>Another player is bothering me</h2>
<p>You can report a message or block a player from chat in the game. If it is a safety concern, email us too.</p>
<h2>Deleting my account</h2>
<p>Open Settings, choose Account, then Delete account. You will need your password and a final confirmation. This cannot be undone.</p>`);
}
