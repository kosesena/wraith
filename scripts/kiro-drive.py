# Drive an interactive `kirocrew chat` (the Kiro agent inside Kiro Crew) through a pty: send one
# prompt, approve tool calls that stay inside the repository, deny the rest (rm, git push, curl,
# sudo), and stop once the agent has been idle for four minutes.
# usage: python3 scripts/kiro-drive.py <prompt.txt> <log.txt> [working dir]
# Keep the prompt under ~1000 characters: the terminal line is cut at 1024.
import os, pty, sys, time, re, select
REPO = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
CWD = os.path.abspath(sys.argv[3]) if len(sys.argv) > 3 else REPO
prompt = open(sys.argv[1]).read().replace('\n', ' ')
log = open(sys.argv[2], 'w')
pid, fd = pty.fork()
if pid == 0:
    os.chdir(CWD)
    os.execv(os.path.expanduser('~/.local/bin/kirocrew'), ['kirocrew', 'chat'])
buf = ''; sent = False; last = time.time(); start = time.time(); recent = ''
def w(s): os.write(fd, s.encode())
while True:
    r, _, _ = select.select([fd], [], [], 1.0)
    if r:
        try: data = os.read(fd, 65536).decode(errors='replace')
        except OSError: break
        log.write(data); log.flush(); buf += data; recent += data; last = time.time()
        clean = re.sub(r'\x1b\[[0-9;?]*[a-zA-Z]', '', recent)
        if not sent and re.search(r'(>|❯|You:)\s*$', clean.strip()[-40:] + ' ') and time.time() - start > 3:
            w(prompt + '\r'); sent = True; recent = ''
        elif re.search(r'\[y\] allow once|\[y/n', clean, re.I):
            tail = clean[-1500:]
            ok = REPO in tail or '.kiro' in tail
            bad = re.search(r'\brm\b|git push|curl|sudo', tail)
            w(('y' if ok and not bad else 'n') + '\r'); log.write(f'\n[[DRIVER answered {"y" if ok and not bad else "n"}]]\n'); recent = ''
    if not sent and time.time() - start > 15:
        w(prompt + '\r'); sent = True; recent = ''
    if sent and time.time() - last > 240: break
    if time.time() - start > 1800: break
try: w('/quit\r'); time.sleep(1)
except OSError: pass
os.kill(pid, 9)
