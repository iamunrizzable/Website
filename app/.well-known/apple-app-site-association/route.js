// Lets the iPhone app (team + bundle ID) use this site's passkeys and saved passwords.
export function GET() {
  return Response.json({ webcredentials: { apps: ['6WX7A54624.TJBAPP'] } });
}
