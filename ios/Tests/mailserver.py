# A stand-in for iCloud Mail, for ios/Tests/checkmail.swift only. Usage: mailserver.py <cert name> <imap port> <smtp port> <log>
import base64, re, socket, ssl, sys, threading
name, imap_port, smtp_port, log_path = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); tls.load_cert_chain(name + '.crt', name + '.key')
log_file = open(log_path, 'w', buffering=1)
def log(*a): print(*a, file=log_file)
b64 = lambda s: base64.b64encode(s.encode()).decode()
MAIL = {
 11: (True, 'From: "Ana Ruiz" <ana@example.com>\r\nTo: me@icloud.com\r\nSubject: =?UTF-8?B?' + base64.b64encode('Caf\u00e9'.encode()[:4]).decode() + '?=\r\n =?UTF-8?B?' + base64.b64encode('Caf\u00e9'.encode()[4:] + b' plans').decode() + '?=\r\nMessage-ID: <a1@example.com>\r\nContent-Type: multipart/mixed; boundary="out"\r\n\r\n--out\r\nContent-Type: multipart/alternative; boundary=in\r\n\r\n--in\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nSee you at 5 at the caf=C3=A9. This line is wr=\r\napped.\r\n--in\r\nContent-Type: text/html\r\n\r\n<b>html copy</b>\r\n--in--\r\n--out\r\nContent-Type: application/pdf; name="menu.pdf"\r\nContent-Disposition: attachment; filename="menu.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\nAAAA\r\n--out--\r\n'),
 12: (False, 'From: "bank@bank.com" <thief@evil.example>\r\nReply-To: <other@evil.example>\r\nSubject: Rent\r\nMessage-ID: <b2@example.com>\r\nContent-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n' + b64('<html><head><style>p{}</style></head><p>Rent is &#36;900 &amp; due</p><p>It&#8217;s late</p></html>') + '\r\n'),
 13: (False, 'From: kim@example.com\r\nSubject: Long\r\nContent-Type: text/plain\r\n\r\n' + 'z' * 90000),
}
moved = {}
class Wire:
    def __init__(self, c): self.c, self.f = c, c.makefile('rb')
    def line(self):
        l = self.f.readline()
        if not l: raise EOFError
        return l.decode().rstrip('\r\n')
    def say(self, s): self.c.sendall(s if isinstance(s, bytes) else (s + '\r\n').encode())
def imap(c):
    w = Wire(tls.wrap_socket(c, server_side=True)); w.say('* OK ready'); authed = False
    while True:
        l = w.line(); data = []
        while (m := re.search(r'\{(\d+)\}$', l)):
            w.say('+ go'); data.append(w.f.read(int(m[1]))); l += ' ' + w.line()
        tag, cmd = l.split(' ', 1); log('IMAP', cmd[:300], data)
        up = cmd.upper()
        if up.startswith('LOGIN'):
            if '"abcd-efgh-ijkl-mnop"' in cmd: authed = True; w.say(tag + ' OK in')
            else: w.say(tag + ' NO [AUTHENTICATIONFAILED] no')
            continue
        if up == 'LOGOUT': w.say('* BYE'); w.say(tag + ' OK'); return
        assert authed or up == 'CAPABILITY'
        if up.startswith(('EXAMINE', 'SELECT')): w.say('* 3 EXISTS'); w.say('* OK [UIDVALIDITY 77] ok')
        elif up == 'CAPABILITY': w.say('* CAPABILITY IMAP4rev1 MOVE UIDPLUS')
        elif up.startswith('LIST'):
            for a in ('* LIST (\\HasNoChildren) "/" INBOX', '* LIST (\\HasNoChildren \\Trash) "/" "Deleted Messages"', '* LIST (\\HasNoChildren) "/" "Archive"', '* LIST (\\Sent) "/" "Sent Messages"'): w.say(a)
        elif up.startswith('UID SEARCH'):
            ids = [i for i in MAIL if i not in moved]
            if 'UNSEEN' in up: ids = [i for i in ids if not MAIL[i][0]]
            if 'FROM "ana' in cmd: ids = [11]
            if data: ids = [11] if 'é'.encode() in data[0] else []
            if (m := re.search(r'UID (\d+)$', cmd)): ids = [i for i in ids if i == int(m[1])]
            if 'HEADER' in up: ids = []
            w.say('* SEARCH ' + ' '.join(map(str, ids)))
        elif up.startswith('UID FETCH'):
            m = re.match(r'UID FETCH ([\d,]+) .*<0\.(\d+)>', cmd)
            for i in map(int, m[1].split(',')):
                if i in moved or i not in MAIL: continue
                b = MAIL[i][1].encode()[:int(m[2])]
                w.say(f'* {i-10} FETCH (UID {i} FLAGS ({chr(92)+"Seen" if MAIL[i][0] else ""}) INTERNALDATE "30-Dec-2026 09:05:00 -0500" BODY[]<0> {{{len(b)}}}'); w.say(b); w.say(')')
        elif up.startswith('UID MOVE'): moved[int(cmd.split()[2])] = cmd
        w.say(tag + ' OK done')
def smtp(c):
    w = Wire(c); w.say('220 hi'); safe = False
    while True:
        l = w.line(); log('SMTP', 'TLS' if safe else 'CLEAR', l); up = l.upper()
        if up.startswith('EHLO'): w.say('250-me'); w.say('250-AUTH LOGIN PLAIN' if safe else '250-STARTTLS'); w.say('250 SIZE 28000000')
        elif up == 'STARTTLS': w.say('220 go'); w = Wire(tls.wrap_socket(w.c, server_side=True)); safe = True
        elif up.startswith('AUTH PLAIN'): w.say('235 ok' if base64.b64decode(l.split()[2]) == b'\0me@icloud.com\0abcd-efgh-ijkl-mnop' else '535 no')
        elif up.startswith('RCPT') and 'nobody@' in l: w.say('550 no')
        elif up == 'DATA':
            w.say('354 go')
            body = []
            while (x := w.line()) != '.': body.append(x)
            log('SENT', '\n'.join(body)); log('END')
            if any('drop@' in x for x in body): w.c.close(); return
            w.say('250 ok')
        elif up == 'QUIT': w.say('221 bye'); return
        else: w.say('250 ok')
def serve(port, job):
    s = socket.create_server(('localhost', port))
    def one(c):
        try: job(c)
        except Exception as e: log('gone', repr(e))
        finally: c.close()
    while True: threading.Thread(target=one, args=(s.accept()[0],), daemon=True).start()
threading.Thread(target=serve, args=(imap_port, imap), daemon=True).start(); serve(smtp_port, smtp)
