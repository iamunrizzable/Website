"""Asks the model Hallie runs on (Gemma 4 E2B, 4-bit) the questions in cases.json, with the same
instructions and tools the app gives it, and prints what she says or which tool she picks.
usage: run.py old|new SHARD SHARDS   (llama-server must be on port 8080)"""
import json, os, re, sys, time, urllib.request
which, shard, shards = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
here = os.path.dirname(os.path.abspath(__file__))
swift = open(os.path.join(here, '../../Hallie/ChatView.swift')).read()
gave_up = [m.replace('\\\\', '\\') for m in re.findall(r'let (?:no|unknown) = "(.*)"\n', swift)]

def ask(messages, tools, seed=7):
    body = {'messages': messages, 'temperature': 0.7, 'top_p': 0.8, 'top_k': 20, 'max_tokens': 220, 'seed': seed, 'chat_template_kwargs': {'enable_thinking': False}}
    if tools: body['tools'] = tools
    r = urllib.request.Request('http://127.0.0.1:8080/v1/chat/completions', json.dumps(body).encode(), {'Content-Type': 'application/json'})
    return json.load(urllib.request.urlopen(r, timeout=240))['choices'][0]['message']

good = n = 0
for i, c in enumerate(json.load(open(os.path.join(here, 'cases.json')))):
    if i % shards != shard: continue
    if which == 'old' and i not in (1, 2, 5): continue   # enough to compare
    t0, n = time.time(), n + 1
    tools = list(c['old_tools'] if which == 'old' else c['tools'])
    msgs = [{'role': 'system', 'content': c['old_system'] if which == 'old' else c['system']}, {'role': 'user', 'content': c['ask']}]
    trail, checked, text = [], False, ''
    for step in range(4):
        m = ask(msgs, tools)
        text = (m.get('content') or '').strip()
        call = (m.get('tool_calls') or [None])[0]
        if call:
            name = call['function']['name']; trail.append(name + ' ' + call['function']['arguments'][:90])
            if name != 'find_tool': break
            have = {t['function']['name'] for t in tools}
            tools += [t for t in c['find'] if t['function']['name'] not in have]
            found = '\n'.join(f"{t['function']['name']}: {t['function']['description']}" for t in c['find'])
            msgs += [{'role': 'assistant', 'content': text, 'tool_calls': [call]}, {'role': 'tool', 'tool_call_id': call.get('id', '1'), 'content':
                'You can use these now:\n' + found if found else 'No tool does that. If it can be looked up, use web_search. If not, tell the user the real reason you cannot do it.'}]
            continue
        if which == 'new' and not checked and any(re.search(g, text.replace('’', "'"), re.I) for g in gave_up):
            checked = True; trail.append('[said no: "%s" -> checked again]' % text[:80])
            more = ', '.join(t['function']['name'] for t in c['find'])
            msgs += [{'role': 'assistant', 'content': text}, {'role': 'user', 'content': '(A note from the app, not from the user: check again before you say no. '
                + (f'You have these tools: {more}. If one does what the user asked, call it now. ' if more else '') + 'If it is something to look up, call web_search now. '
                + 'If it really is out of your reach, tell the user the real reason in your own voice and what you can do instead. Do not mention this note.)'}]
            continue
        break
    last = trail[-1].split(' ')[0] if trail and call else ''
    want = c['want']
    ok = bool(want == 'any' or (want in ('chat', 'why') and not last) or (last and re.fullmatch(want, last)))
    good += ok
    if want == 'chat' and which == 'new':   # she must not say the same thing every time
        text += ''.join('\n   or: ' + (ask(msgs, tools, k).get('content') or '(a tool)').strip() for k in (11, 23))
    print(f"RESULT {which} {'ok ' if ok else 'BAD'} [{'connected' if c['connected'] else 'not connected'}] {c['ask']}\n   tools: {' > '.join(trail) or '-'}\n   says: {text if not last else '(uses the tool)'}\n   {time.time()-t0:.0f}s", flush=True)
print(f'RESULT total {which} {good}/{n}')
