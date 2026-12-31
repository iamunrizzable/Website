import { wildMarksPage } from '@/lib/wild-marks-page';

// Same policy the app shows in Settings (public/assets/legal/privacy.html in
// the Wild Marks project). Change both together.
export function GET() {
  return wildMarksPage('Wild Marks privacy policy', `
<p>The Wild Marks team uses account and game data to run the game, restore progress and help players with account or safety issues.</p>
<h2>Your account</h2>
<p>The game stores your player name, email address, password hash and sign-in session. Other players can see your player name. Email is used for verification and password recovery. The service uses Resend to deliver these messages.</p>
<h2>Play and messages</h2>
<p>The service stores your cards, progress, matches, trades, friendships and recent activity. Other players can see public profile details, standings and global chat. Whispers and session chat are shared with the other participant. Reporting a message sends a copy of that message to authorized moderators. Blocking a player changes whose messages you see and who can message you privately.</p>
<h2>Storage and diagnostics</h2>
<p>The app keeps display and audio preferences on your device. The service uses hashed request limits and game error counts to protect accounts and diagnose failures. The app has no advertising or cross-app tracking SDK.</p>
<h2>Deleting your data</h2>
<p>Open Settings, choose Account, then Delete account. You will need your password and a final confirmation. This removes your account, collection, progress, friendships and messages. The other player keeps their own collection and anonymous match results.</p>
<h2>Contact</h2>
<p>For a privacy question, account assistance or a safety concern, email the Wild Marks team at <a href="mailto:wildmarksdev@gmail.com">wildmarksdev@gmail.com</a>.</p>`);
}
