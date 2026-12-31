"""A phone through adb, and the pages of the app through the DevTools of its web view. Only the standard library."""
import base64
import json
import os
import re
import socket
import struct
import subprocess
import tempfile
import time
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

APP = 'org.hyvault.today'
PORT = 9222


class Failed(Exception):
    pass


def wait(what, ask, most=30, every=.4):
    """Ask until the answer is true. An error counts as a no, and ends in the message."""
    end, last = time.time() + most, None
    while True:
        try:
            last = ask()
            if last:
                return last
        except (Failed, OSError, ValueError, subprocess.SubprocessError, ET.ParseError) as error:
            last = error
        if time.time() > end:
            raise Failed(f'{what}: not after {most} s ({str(last)[:300]})')
        time.sleep(every)


def adb(*args, binary=False, most=60):
    out = subprocess.run(['adb', *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=most)
    if out.returncode and args[0] != 'shell':
        raise Failed(f'adb {" ".join(args)}: {out.stdout[-300:]!r}')
    return out.stdout if binary else out.stdout.decode(errors='replace')


def shell(command, **more):
    return adb('shell', command, **more)


# ---------------------------------------------------------------- what is on the screen, outside of web pages

class Node:
    def __init__(self, xml):
        self.text, self.about, self.kind = xml.get('text', ''), xml.get('content-desc', ''), xml.get('class', '')
        self.owner = xml.get('package', '')
        self.left, self.top, self.right, self.bottom = map(int, re.findall(r'-?\d+', xml.get('bounds')))
        self.checked = xml.get('checked') == 'true'

    def __repr__(self):
        return f'{self.kind.split(".")[-1]} {self.text or self.about!r} [{self.left},{self.top}][{self.right},{self.bottom}]'

    def tap(self):
        tap((self.left + self.right) // 2, (self.top + self.bottom) // 2)


def nodes():
    out = shell('uiautomator dump /data/local/tmp/ui.xml && cat /data/local/tmp/ui.xml')
    if '<?xml' not in out:
        raise Failed(out.strip()[-200:])
    found = [Node(n) for n in ET.fromstring(out[out.index('<?xml'):]).iter('node')]
    # A new emulator is slow: its own launcher stops responding for a while.
    slow = next((n for n in found if re.search("isn.t responding", n.text) and 'hyvault' not in n.text), None)
    if slow:
        next(n for n in found if n.text == 'Wait').tap()
        raise Failed(slow.text)
    return found


def on_screen(pattern, kind=''):
    """The first thing whose text or description matches."""
    found = [n for n in nodes() if (re.search(pattern, n.text) or re.search(pattern, n.about)) and kind in n.kind and n.right > n.left and n.bottom > n.top]
    return found[0] if found else None


def see(pattern, kind='', most=30):
    return wait(f'{pattern!r} on the screen', lambda: on_screen(pattern, kind), most)


def tap(x, y):
    shell(f'input tap {round(x)} {round(y)}')


def size():
    return tuple(map(int, re.findall(r'(\d+)x(\d+)', shell('wm size'))[-1]))


def swipe(up=True, part=.35):
    width, height = size()
    a, b = height * (.5 + part / 2), height * (.5 - part / 2)
    shell(f'input swipe {width // 2} {round(a if up else b)} {width // 2} {round(b if up else a)} 400')


def scroll_to(pattern, kind='', turns=14):
    for _ in range(turns):
        found = on_screen(pattern, kind)
        if found and found.bottom < size()[1] * .93:
            return found
        swipe()
        time.sleep(.6)
    raise Failed(f'{pattern!r} is not on this page')


def key(name):
    shell(f'input keyevent KEYCODE_{name}')


def write(text):
    """As typed on a keyboard."""
    shell("input text '" + text.replace(' ', '%s').replace("'", "'\\''") + "'")


def focus():
    return re.findall(r'mCurrentFocus=Window\{\S+ \S+ ([^}]+)\}', shell('dumpsys window'))[-1:] or ['']


def in_front(name, most=30):
    wait(f'{name} in front', lambda: name in focus()[0], most)


def toast():
    """The text of the messages shown now."""
    return re.findall(r'ToastRecord\{.*? text=(.*?) duration=', shell('dumpsys notification'), re.S)


def keyboard():
    """Where the keyboard starts, or None."""
    if 'mInputShown=true' not in shell('dumpsys input_method'):
        return None
    tops = [int(top) for line in shell('dumpsys window').splitlines() if re.search(r'type=(ITYPE_IME|ime)\b.*visible=true', line)
            for top in re.findall(r'rame=\[-?\d+,(\d+)\]\[', line)]
    return max(tops, default=0) or None


def pid():
    return shell(f'pidof {APP}').strip()


def picture():
    """The screen as a PNG. Before Android 14 a protected window gives nothing: then the emulator itself takes it."""
    png = adb('exec-out', 'screencap', '-p', binary=True)
    if png[:4] == b'\x89PNG':
        return png
    with tempfile.TemporaryDirectory() as folder:
        adb('emu', 'screenrecord', 'screenshot', folder)
        found = wait('a picture', lambda: [f for f in Path(folder).iterdir() if f.stat().st_size], 5)
        return found[0].read_bytes()


def pixel(x, y):
    """The colour there, or None in a protected window."""
    raw = adb('exec-out', 'screencap', binary=True)
    if len(raw) < 100:
        return None
    width, height = struct.unpack('<II', raw[:8])
    at = len(raw) - width * height * 4 + (round(y) * width + round(x)) * 4
    return '#%02x%02x%02x' % tuple(raw[at:at + 3])


# ---------------------------------------------------------------- the pages

class DevTools:
    """One conversation over a web socket: enough to ask one thing at a time."""

    def __init__(self, address):
        host, path = re.match(r'ws://([^/]+)(/.*)', address).groups()
        self.at, self.asked = socket.create_connection(('localhost', PORT), 10), 0
        self.at.sendall(f'GET {path} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                        f'Sec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
        head = b''
        while not head.endswith(b'\r\n\r\n'):
            head += self.take(1)
        if b' 101 ' not in head:
            raise Failed(head[:200])

    def take(self, n):
        out = b''
        while len(out) < n:
            part = self.at.recv(n - len(out))
            if not part:
                raise Failed('the page went away')
            out += part
        return out

    def ask(self, method, most=40, **params):
        self.asked += 1
        data = json.dumps({'id': self.asked, 'method': method, 'params': params}).encode()
        length = bytes([0x80 | len(data)]) if len(data) < 126 else b'\xfe' + struct.pack('>H', len(data))
        if len(data) > 65535:
            raise ValueError('too long')
        self.at.settimeout(most)
        self.at.sendall(b'\x81' + length + bytes(4) + data)
        text = b''
        while True:
            first, second = self.take(2)
            size = second & 127
            if size > 125:
                size = struct.unpack('>H' if size == 126 else '>Q', self.take(2 if size == 126 else 8))[0]
            part = self.take(size)
            if first & 15 > 7:  # not a message: a ping, or a goodbye
                continue
            text += part
            if not first & 128:
                continue
            answer, text = json.loads(text), b''
            if answer.get('id') == self.asked:
                return answer

    def close(self):
        self.at.close()


HELP = '''
const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
const find = (css, text = '') => [...document.querySelectorAll(css)].find((e) => seen(e) && ((e.getAttribute('aria-label') ?? '') + ' ' + e.textContent).includes(text));
const quiet = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
'''


def pages():
    running = pid()
    if not running:
        raise Failed('the app is not running')
    adb('forward', f'tcp:{PORT}', f'localabstract:webview_devtools_remote_{running.split()[0]}')
    with urllib.request.urlopen(f'http://localhost:{PORT}/json', timeout=10) as answer:
        return [p for p in json.load(answer) if p['type'] == 'page']


def js(code, hidden=False):
    """The value of an expression in the page shown, or in the hidden one that prepares the widget."""
    found = [p for p in pages() if p['url'].endswith('feed.html') == hidden and p['url'] != 'about:blank']
    if not found:
        raise Failed('no page')
    tools = DevTools(found[0]['webSocketDebuggerUrl'])
    try:
        answer = tools.ask('Runtime.evaluate', expression=f'(async () => {{ {HELP} return ({code}); }})()', awaitPromise=True, returnByValue=True)
    finally:
        tools.close()
    result = answer.get('result', {})
    if 'exceptionDetails' in result or 'error' in answer:
        raise Failed(json.dumps(result.get('exceptionDetails', answer))[:400])
    return result['result'].get('value')


def until(code, what='', most=30):
    return wait(what or code, lambda: js(f'!!({code})'), most)


def web_view():
    """Where the web view is on the screen: left, top, right, bottom."""
    around = []
    for line in shell(f'dumpsys activity {APP}/.Vault').splitlines():
        found = re.match(r'( *)([\w.$]+)\{\S+ \S+ \S+ (-?\d+),(-?\d+)-(-?\d+),(-?\d+)', line)
        if not found:
            continue
        depth, name, box = len(found[1]), found[2], list(map(int, found.groups()[2:]))
        around = [a for a in around if a[0] < depth]
        x, y = sum(a[1] for a in around), sum(a[2] for a in around)
        if name.endswith('WebView'):
            return box[0] + x, box[1] + y, box[2] + x, box[3] + y
        around.append((depth, box[0], box[1]))
    raise Failed('no web view')


def press(css, text='', most=30):
    """A finger on something of the page. It must be there, and not under something else."""
    ask = f'''(async () => {{
        const e = find({json.dumps(css)}, {json.dumps(text)});
        if (!e) return null;
        e.scrollIntoView({{ block: 'center' }});
        await quiet();
        const r = e.getBoundingClientRect(), x = r.x + r.width / 2, y = r.y + r.height / 2, on = document.elementFromPoint(x, y);
        return {{ x: x * devicePixelRatio, y: y * devicePixelRatio, free: !!on && (e.contains(on) || on.contains(e)), on: on?.outerHTML.slice(0, 120) }};
    }})()'''
    at = wait(f'{css} {text}', lambda: js(ask), most)
    if not at['free']:
        raise Failed(f'{css} {text} is under {at["on"]}')
    left, top, *_ = web_view()
    tap(left + at['x'], top + at['y'])
