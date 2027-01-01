#!/usr/bin/env python3
"""The app on a phone, used as its owner would, against github.mjs: `python3 drive.py pages|widget hyvault-*.apk FOLDER`.

Needs one emulator, app/node_modules, and three APKs built with HYVAULT_TEST_GITHUB=http://10.0.2.2:18080 and
HYVAULT_RELEASES=sam/hyvault: this version, and two older ones that are updated to it. Next to them, stranger.apk is the second one, signed by someone else. A step that fails is noted, with a picture, and the next ones go on. FOLDER gets the pictures and the logs."""
import base64
import json
import re
import struct
import subprocess
import sys
import time
import traceback
import urllib.request
from pathlib import Path
from urllib.parse import quote

from device import (APP, Failed, adb, focus, in_front, js, key, keyboard, nodes, on_screen, picture, pid, pixel, press, scroll_to,
                    see, shell, size, swipe, tap, toast, until, wait, web_view, write)

HERE = Path(__file__).resolve().parent
SERVER, REPO, KEY = 18080, 'sam/my-vault', 'github_pat_ONLY_FOR_THE_TEST_ON_A_PHONE'
DARK, LIGHT = '#100e12', '#f8f3eb'
part, old, newer, new, out = sys.argv[1], *map(Path, sys.argv[2:6])
SLOW = 'notes/permanent/Slow looking.md'
steps, results, shots, allowed = [], [], 0, False
placed = False


def step(*parts):
    """A step of both parts, or of one. Without the vault open, the others make no sense."""
    def add(does):
        if not parts or part in parts:
            steps.append(does)
        return does
    return add


def shot(name):
    global shots
    shots += 1
    (out / f'{shots:02}-{name}.png').write_bytes(picture())


def github(path, data=None):
    with urllib.request.urlopen(f'http://localhost:{SERVER}/test/{path}', data and json.dumps(data).encode(), timeout=20) as answer:
        return json.load(answer)


def commits():
    return github('commits')


def saved(message, since, most=40):
    """The commit with this message, made after `since` commits. What it changed."""
    return wait(f'the commit {message!r}', lambda: next((c for c in commits()[:max(0, len(commits()) - since)] if message in c['message']), None), most)


def today():
    return time.strftime('%Y-%m-%d', time.gmtime())


def task(title, **more):
    fields = {'type': 'task', 'title': title, 'status': 'today', 'picked': today(), 'created': today(), 'source': 'owner', **more}
    return '---\n' + ''.join(f'{k}: {v}\n' for k, v in fields.items()) + '---\n'


# ---------------------------------------------------------------- the app

def launch():
    shell(f'am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n {APP}/.Setup')


def stop():
    shell(f'am force-stop {APP}')


def settled():
    until("!!document.querySelector('main h1') && !document.querySelector('.loading, main [aria-busy=true]') && document.fonts.status === 'loaded'", 'the page')


def vault():
    for _ in range(4):
        if '.Vault' in focus()[0]:
            break
        if '.Setup' in focus()[0]:
            key('BACK')
        else:
            launch()
        time.sleep(1)
    in_front('.Vault')
    settled()


def go(page):
    vault()
    js("document.querySelectorAll('dialog[open]').forEach((d) => d.dispatchEvent(new Event('cancel', { cancelable: true })))")
    js(f'location.hash = {json.dumps(page)}')
    until(f'location.hash.startsWith({json.dumps(page)}) && !document.querySelector("dialog.modal[open]")')
    settled()
    fits()


def into_the_text(line=''):
    """A finger on a line of the open page, which is written where it is read."""
    press('.is-page .cm-line', line)
    until("document.activeElement?.closest('.cm-content') && true", 'the cursor in the text')
    wait('the keyboard', keyboard)  # what is typed before it is there can be lost
    time.sleep(.5)


def fits():
    wide = js('document.documentElement.scrollWidth - document.documentElement.clientWidth')
    if wide > 1:
        raise Failed(f'the page is {wide} px wider than the screen')


def against_the_keyboard():
    bottom, top = web_view()[3], keyboard()
    if abs(bottom - top) > 2:
        raise Failed(f'the page ends at {bottom}, the keyboard starts at {top}')


def home():
    """The home screen, where the widget is once it was placed: the launcher may put it on its second page."""
    key('HOME')
    wait('the home screen', lambda: 'auncher' in focus()[0])

    def there():
        if any(n.about == 'Open swipe gallery' for n in nodes()):
            return True
        shell(f'input swipe {size()[0] * 9 // 10} {size()[1] // 2} {size()[0] // 10} {size()[1] // 2} 200')
        return False
    if placed:
        wait('the widget on the home screen', there, 30, 1.5)


def put_away():
    """The system closes the app in the background, as it does when it needs room."""
    home()

    def gone():
        shell(f'am kill {APP}')
        return not pid()
    wait('the app closed', gone)


def app_settings():
    global allowed
    go('#/today')
    press('.nav-tools button', 'Settings')
    press('.settings-modal .btn', 'Open')
    if not allowed:  # Android asks once about notifications
        in_front('ermission')
        shot('notifications')
        see('^Allow$', 'Button').tap()
        allowed = True
    in_front('.Setup')
    time.sleep(1)
    in_front('.Setup', 5)


def capture(text, to=''):
    press('.tabbar button', 'Capture')
    until("document.activeElement?.id === 'capture-text'")
    write(text)
    if to:
        press('.capture-hints .chip', to)
    press('.capture-modal .btn-accent')


def form(repo, secret):
    scroll_to('^A key for this app$')
    for at, text in enumerate([repo, secret]):
        fields = wait('two fields', lambda: [n for n in nodes() if 'EditText' in n.kind][:2])
        if at >= len(fields):
            swipe(part=.2)
            fields = [n for n in nodes() if 'EditText' in n.kind]
        fields[-1 if at else 0].tap()
        wait('the keyboard', keyboard)
        time.sleep(.5)
        shell('input keycombination 113 29')  # Ctrl+A: what was there is replaced
        write(text)
    shot('form-with-the-keyboard')
    if keyboard():
        key('BACK')
        wait('the keyboard to close', lambda: not keyboard())
    scroll_to('^(Open|Save)$', 'Button').tap()


# ---------------------------------------------------------------- opening the vault

def kept():
    return shell(f'run-as {APP} cat shared_prefs/today.xml')


@step('pages')
def updated_from_a_dashboard():
    """Until 1.0.0 the app could be connected to a dashboard online. It asks for GitHub instead, and keeps the choices."""
    saved = '''<map><string name="host">vault-example.pages.dev</string><string name="sealed">QUJD.QUJD</string><int name="latest" value="99999" />
        <string name="status"></string><string name="choices">{&quot;theme&quot;:&quot;dark&quot;,&quot;limit&quot;:7}</string></map>'''
    shell(f"echo {base64.b64encode(saved.encode()).decode()} | base64 -d | run-as {APP} sh -c 'mkdir -p shared_prefs && cat > shared_prefs/today.xml'")
    launch()
    see('works without your dashboard')
    see('Open your vault')
    time.sleep(1)
    shot('was-on-a-dashboard')
    wait('the old keys erased', lambda: 'pages.dev' not in kept() and 'QUJD' not in kept())
    if on_screen('Install the update'):
        raise Failed('the update of the dashboard is still offered')
    stop()


@step()
def first_start():
    launch()
    see('Open your vault')
    time.sleep(1)
    shot('first-start')
    top, bottom = pixel(20, 8), pixel(20, size()[1] - 8)
    if top and (top, bottom) != (DARK, DARK):
        raise Failed(f'the bars are not of the colour of the page: {top}, {bottom}')


@step('pages')
def a_wrong_key():
    form(REPO, 'github_pat_THIS_KEY_IS_NOT_THE_RIGHT_ONE')
    see('GitHub does not know this key')
    time.sleep(.5)
    shot('wrong-key')
    see('^OK$', 'Button').tap()


@step('pages')
def a_wrong_name():
    form('sam/another-vault', KEY)
    see('This key does not open sam/another-vault')
    time.sleep(.5)
    shot('wrong-name')
    see('^OK$', 'Button').tap()


@step()
def the_right_key():
    form(REPO, KEY)
    time.sleep(2)
    shot('after-the-right-key')
    in_front('.Vault')
    settled()
    time.sleep(1)
    shot('vault-opened')
    if part == 'pages' and '&quot;limit&quot;:7' not in kept():
        raise Failed('what was chosen for the widget is lost')


# ---------------------------------------------------------------- the pages

@step('pages')
def every_page():
    for page, words in {'today': 'Choose a cover', 'assistant': 'What changed', 'tasks': 'Read the proofs', 'projects': 'Salt', 'inbox': '',
                        'notes': 'A shore is an archive', 'graph': '', 'memory': '', 'search': 'Recent'}.items():
        go(f'#/{page}')
        until(f'document.querySelector("main").textContent.includes({json.dumps(words)})', f'{words!r} on {page}')
        time.sleep(3 if page == 'graph' else .7)
        shot(f'page-{page}')
    go('#/graph')
    drawn = """[...document.querySelectorAll('canvas')].some((c) => new Set(new Uint32Array(c.getContext('2d').getImageData(0, 0, c.width, c.height).data.buffer)).size > 5)"""
    until(drawn, 'the graph drawn')


@step('pages')
def tabs_and_a_note():
    go('#/today')
    press('.tabbar a', 'Tasks')
    until("location.hash === '#/tasks'")
    press('.tabbar a', 'Notes')
    until("location.hash === '#/notes'")
    settled()
    press('main a', 'Slow looking')
    until("document.querySelector('h1.note-title')?.textContent === 'Slow looking'")
    fits()
    time.sleep(.7)
    shot('note')
    key('BACK')
    until("location.hash === '#/notes'", 'back to the notes')


@step('pages')
def tick_a_task():
    go('#/today')
    before = len(commits())
    press('main .check', 'Sketch the seed pods')
    change = saved('done task "Sketch the seed pods', before)
    if 'status: done' not in str(change['files']):
        raise Failed(change)
    until("!find('main .task--today', 'Sketch the seed pods')")
    settled()
    shot('task-ticked')


@step('pages')
def edit_a_note():
    go('#/notes/' + quote('notes/fleeting/The hour nobody owns.md', safe=''))
    before = len(commits())
    into_the_text()
    write('Written on a phone. ')
    until("document.querySelector('.cm-content').innerText.includes('Written on a phone.')")
    time.sleep(1)
    shot('editor')
    hidden = js("(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return r.bottom > innerHeight || r.top < 0; })()")
    if hidden:
        raise Failed('the keyboard hides the text being written')
    against_the_keyboard()
    press('.editor-save')
    if 'Written on a phone.' not in str(saved('The hour nobody owns', before)['files']):
        raise Failed('not the text that was written')
    until("!document.querySelector('.editor-save')")
    shot('note-saved')


@step('pages')
def follow_a_link():
    go('#/notes/' + quote('notes/permanent/Order of return.md', safe=''))
    press('.is-page [data-href]', 'Reeds and recovery')
    until("decodeURIComponent(location.hash).includes('Reeds and recovery')", 'the page of the link')
    time.sleep(1)
    if keyboard():
        raise Failed('a link opened the keyboard')
    press('.note-lock')
    until("document.querySelector('.prose.note-body') && !document.querySelector('.cm-content')", 'the text locked')
    shot('locked')
    press('.note-lock')
    until("!!document.querySelector('.cm-content')", 'the text unlocked')


@step('pages')
def leave_an_edit():
    go('#/notes/' + quote('notes/fleeting/A map that forgets.md', safe=''))
    into_the_text()
    write('Not to keep. ')
    until("document.querySelector('.cm-content').innerText.includes('Not to keep.')")
    press('.editor-cancel')
    see('Discard', most=8)
    time.sleep(.5)
    shot('discard')
    see('^(OK|Discard)$', 'Button').tap()
    until("!document.querySelector('.editor-save') && !document.querySelector('main').innerText.includes('Not to keep.')", 'the edit dropped')


@step('pages')
def capture_and_turn():
    go('#/today')
    before = len(commits())
    press('.tabbar button', 'Capture')
    until("document.activeElement?.id === 'capture-text'")
    wait('the keyboard', keyboard)
    write('A thought while walking')
    time.sleep(1)
    shot('capture')
    low = js("Math.max(...[...document.querySelectorAll('.capture-modal .btn, #capture-text')].map((e) => e.getBoundingClientRect().bottom)) - innerHeight")
    if low > 0:
        raise Failed('the keyboard hides the form')
    against_the_keyboard()
    shell('cmd window user-rotation lock 1')
    until(f'Math.abs(innerWidth * devicePixelRatio - {size()[1]}) < 200', 'the phone turned')
    time.sleep(4)
    shot('capture-turned')
    if js("document.querySelector('#capture-text')?.value") != 'A thought while walking':
        raise Failed('turning the phone lost the text')
    shell('cmd window user-rotation lock 0')
    until('innerWidth < 600', 'the phone turned back')
    time.sleep(1)
    press('.capture-modal .btn-accent', 'Capture')
    if 'A thought while walking' not in str(saved('capture', before)['files']):
        raise Failed('not the text that was written')
    until("find('.toast', 'Saved to inbox')")
    shot('captured')


@step('pages')
def undo_a_change():
    go('#/assistant')
    before = len(commits())
    press('.change-toggle', 'dd steps to')
    press('.change-undo-ask')
    until("!!find('.change-undo')")
    time.sleep(.5)
    shot('undo')
    press('.change-undo .btn-accent', 'Undo')
    saved('undo "', before)
    until("find('.toast', 'Undone') || find('[role=status]', 'Undone')")


@step('pages')
def the_back_button():
    go('#/today')
    press('.tabbar a', 'Tasks')
    settled()
    press('main a.task-link')
    until("!!document.querySelector('dialog.sheet[open]')", 'the sheet of a task')
    time.sleep(.7)
    shot('task')
    key('BACK')
    until("!document.querySelector('dialog[open]') && location.hash === '#/tasks'", 'the sheet closed')
    press('.nav-tools button', 'Settings')
    until("!!document.querySelector('.settings-modal[open]')")
    key('BACK')
    until("!document.querySelector('dialog[open]')", 'the settings closed')
    if not js("location.hash === '#/tasks'"):
        raise Failed('closing a dialog also changed the page')
    for _ in range(40):
        if '.Vault' not in focus()[0]:
            break
        key('BACK')
        time.sleep(.6)
    wait('the app left', lambda: 'auncher' in focus()[0], 5)
    launch()
    in_front('.Vault')
    settled()


@step('pages')
def light_colours():
    go('#/today')
    press('.nav-tools button', 'Settings')
    press('.settings-modal .seg-btn', 'Light')
    time.sleep(1.5)
    shot('settings-light')
    key('BACK')
    until("!document.querySelector('dialog[open]')")
    time.sleep(1)
    shot('today-light')
    colours = pixel(20, 8), pixel(20, size()[1] - 8)
    look = re.findall(r'apr=([A-Z_| ]*)', shell('dumpsys window'))
    if colours[0] and colours != (LIGHT, LIGHT):
        raise Failed(f'the bars are {colours} around a light page')
    if not any('LIGHT_STATUS_BARS' in a and 'LIGHT_NAVIGATION_BARS' in a for a in look):
        raise Failed(f'light icons on light bars: {look}')
    for page in 'assistant', 'tasks', 'notes', 'graph', 'search', 'notes/' + quote('notes/permanent/Slow looking.md', safe=''):
        go(f'#/{page}')
        time.sleep(3 if page == 'graph' else .7)
        shot(f'light-{page.split("%2F")[-1].split(".")[0].replace("%20", "-").lower()}')
    into_the_text()
    write('Not to keep. ')
    time.sleep(1)
    shot('light-editor')
    press('.editor-cancel')
    see('Discard', most=8)
    time.sleep(.5)
    shot('light-discard')
    see('^OK$', 'Button').tap()
    go('#/today')
    press('.nav-tools button', 'Settings')
    press('.settings-modal .seg-btn', 'Dark')
    until("!!find('.settings-modal .seg-btn[aria-pressed=true]', 'Dark')")
    wait('dark bars', lambda: pixel(20, 8) != LIGHT, 5)
    shot('settings-dark')


@step('pages')
def links_outside():
    github('commit', {'message': 'agent: a note with links', 'files': {'notes/reference/Where to look.md':
           f'---\ntype: note\nkind: reference\ncreated: {today()}\nsource: owner\n---\nThe [tables](https://example.org/tides) of the station.\n'}})
    go('#/today')
    press('.nav-tools .sync')
    until("!document.querySelector('.nav-tools .sync[disabled]') && !document.querySelector('.spin')")
    go('#/notes/notes%2Freference%2FWhere%20to%20look.md')
    press('.note-body [data-href]', 'tables')
    wait('the link given to the phone', lambda: re.search(r'START.*VIEW.*dat=https://example\.org', adb('logcat', '-d', '-s', 'ActivityTaskManager:I')), 15)
    time.sleep(2)
    shot('link-outside')
    launch()
    in_front('.Vault')
    if not js("location.origin === 'https://appassets.androidplatform.net' && location.hash.startsWith('#/notes/')"):
        raise Failed('the web view followed the link')


@step('pages')
def settings_of_the_app():
    app_settings()
    see('This is your widget')
    time.sleep(2)
    shot('app-settings')
    for i in range(7):
        swipe(part=.7)
        time.sleep(1)
        shot(f'app-settings-{i + 2}')
        if on_screen('^Version '):
            break
    key('BACK')
    in_front('.Vault')


# ---------------------------------------------------------------- without GitHub

@step('pages')
def offline():
    go('#/today')
    before = len(commits())
    github('state', {'offline': True})
    stop()
    launch()
    in_front('.Vault')
    settled()
    until("document.querySelector('main').innerText.includes('Choose a cover')", 'the copy kept on the phone')
    until("!!find('.notice', 'What you change is kept here')", 'a word about it')
    shot('offline')
    press('main .check', 'Return the tide gauge')
    until("!find('main .task--today', 'Return the tide gauge')", 'the task done')
    shot('offline-tick')
    capture('Fog on the quay')
    until("find('.toast', 'Saved to inbox')")
    go('#/inbox')
    until("document.querySelector('main').innerText.includes('Fog on the quay')", 'the capture kept on the phone')
    shot('offline-capture')
    github('state', {'offline': False})
    if len(commits()) != before:
        raise Failed('a commit was made')
    press('.nav-tools .sync')
    saved('Return the tide gauge', before)
    saved('Fog on the quay', before)
    until("!find('.notice', 'What you change')", 'the notice gone')


def text_of(path):
    """The file as the last commit that touched it left it."""
    return next(c['files'][path] for c in commits() if path in c['files'])


@step('pages')
def edited_on_both_sides():
    github('commit', {'message': 'agent: a note for two', 'files': {'notes/reference/Two hands.md':
           f'---\ntype: note\nkind: reference\ncreated: {today()}\nsource: owner\n---\nFirst.\n\nSecond.\n\nThird.\n'}})
    two = 'notes/reference/Two hands.md'
    go('#/today')
    press('.nav-tools .sync')
    until("!document.querySelector('.nav-tools .sync[disabled]') && !document.querySelector('.spin')")
    go('#/notes/' + quote(two, safe=''))
    before = len(commits())
    github('state', {'offline': True})
    into_the_text('Third.')
    write(' Written on the ferry.')
    press('.editor-save')
    until("!document.querySelector('.editor-save') && !!find('.toast', 'Saved here')", 'the text kept on the phone')
    shot('edited-offline')
    stop()  # it must survive that
    launch()
    in_front('.Vault')
    settled()
    go('#/notes/' + quote(two, safe=''))
    until("!document.querySelector('.editor-save') && document.querySelector('.note-body').innerText.includes('Written on the ferry')", 'the text kept on the phone')
    github('commit', {'message': 'agent: from elsewhere', 'files': {two: text_of(two).replace('First.', 'First, from a computer.')}})
    github('state', {'offline': False})
    press('.nav-tools .sync')
    saved('edit note "Two hands"', before)
    text = text_of(two)
    if text.count('Written on the ferry') != 1 or 'First, from a computer.' not in text:
        raise Failed(text)
    until("document.querySelector('.note-body').innerText.includes('from a computer')", 'both changes on the page')
    shot('edited-on-both-sides')


@step('pages')
def a_photo():
    go('#/notes/' + quote(SLOW, safe=''))
    before = len(commits())
    press('.note-photo-btn')
    wait('the camera', lambda: 'amera' in focus()[0] or 'ermission' in focus()[0], 40)
    # Each version of Android has its own camera, with its own first questions.
    asked = '(?i)^(next|continue|got it|ok|no thanks|skip|don.t allow|deny|while using the app)$'
    for _ in range(12):
        time.sleep(2)
        if '.Vault' in focus()[0]:
            break
        try:
            on = nodes()
        except Failed:
            continue
        shot('camera')
        pick = next((n for pattern in ('(?i)^(done|accept|use photo|save)', asked, '(?i)shutter|^(take|capture)( a)? (photo|picture)')
                     for n in on if re.search(pattern, n.text) or re.search(pattern, n.about)), None)
        if pick:
            pick.tap()
        else:
            key('CAMERA')
    in_front('.Vault')
    until("[...document.querySelectorAll('.note-body img')].some((i) => i.naturalWidth > 100)", 'the photo in the note')
    change = saved('add a photo to note', before)
    if SLOW not in change['files'] or not any(path.endswith('.jpg') for path in change['files']):
        raise Failed(change)
    js("document.querySelector('.note-body img').scrollIntoView({ block: 'center' })")
    time.sleep(1)
    shot('photo')
    github('state', {'offline': True})
    stop()
    launch()
    in_front('.Vault')
    settled()
    go('#/notes/' + quote(SLOW, safe=''))
    until("[...document.querySelectorAll('.note-body img')].some((i) => i.naturalWidth > 100)", 'the photo, without a connection')
    github('state', {'offline': False})


@step('pages')
def key_refused():
    go('#/today')
    before = len(commits())
    github('state', {'status': 401})
    capture('Written with an old key')
    until("document.querySelector('.capture-modal[open] #capture-text')?.value === 'Written with an old key'", 'the text back in its window')
    time.sleep(1)
    shot('capture-refused')
    github('state', {'status': 0})
    press('.capture-modal .btn-accent', 'Capture')
    saved('Written with an old key', before)
    github('state', {'status': 401})
    stop()
    launch()
    in_front('.Vault')
    until("!!find('.notice', 'no longer accepts the key')", 'a word about the key')
    if not js("document.querySelector('main').innerText.includes('Choose a cover')"):
        raise Failed('the copy is not shown')
    shot('key-refused')
    stop()
    shell(f'run-as {APP} rm -f files/vault.tar.gz')
    shell(f"run-as {APP} sed -i '/name=\"copy\"/d' shared_prefs/today.xml")
    launch()
    in_front('.Vault')
    until("!!find('.notice', 'Your vault did not open') && !!find('.notice', 'no longer accepts the key')")
    shot('key-refused-without-a-copy')
    github('state', {'status': 0})
    press('.notice .btn', 'Retry')
    settled()


@step('pages')
def closed_in_the_background():
    page = '#/notes/' + quote('notes/permanent/Slow looking.md', safe='')
    go(page)
    put_away()
    launch()
    in_front('.Vault')
    settled()
    if js('location.hash') != page:
        raise Failed(f'opened again on {js("location.hash")}')


@step('pages')
def letters_stay_in_order():
    """Typed as a person does, on a busy phone: whatever redraws the text between two letters can move the next one."""
    busy = [subprocess.Popen(['adb', 'shell', 'timeout 150 yes > /dev/null'], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for _ in range(5)]
    try:
        for words in ['the tide leaves small rooms of water and each keeps a little of the night ', 'nobody [[hears the last boat but the lamp and the heron know when it is home ']:
            go('#/today')
            go('#/notes/' + quote('notes/fleeting/The hour nobody owns.md', safe=''))
            before = len(commits())
            into_the_text()
            shell('; '.join(f"input text '{letter.replace(' ', '%s')}'" for letter in words), most=170)
            time.sleep(3)
            written = js("document.querySelector('.cm-content').innerText").replace('\u00a0', ' ')
            if words.strip() not in written:
                raise Failed(f'{words!r} became {written[:260]!r}')
            press('.editor-save')
            saved('The hour nobody owns', before)
            until("!document.querySelector('.editor-save')")
    finally:
        shell('pkill yes')
        for one in busy:
            one.kill()


# ---------------------------------------------------------------- the widget

def on_widget(pattern, most=30, kind=''):
    return wait(f'{pattern!r} on the widget', lambda: next((n for n in nodes() if 'auncher' in n.owner + focus()[0] and kind in n.kind
                and (re.search(pattern, n.text) or re.search(pattern, n.about))), None), most)


@step('widget')
def place_the_widget():
    global placed
    app_settings()
    scroll_to('^Place it on the home screen$', 'Button').tap()
    button = see('(?i)^add( to home screen| automatically)?$', 'Button')
    shot('place-the-widget')
    for _ in range(3):  # a slow phone misses a tap
        button.tap()
        time.sleep(4)
        if 'auncher' not in focus()[0]:
            break
    time.sleep(2)
    placed = True
    home()
    on_widget('Choose a cover')
    time.sleep(1)
    shot('widget')


@step('widget')
def widget_wakes_the_app():
    put_away()
    github('commit', {'message': 'agent: a task from elsewhere', 'files': {'tasks/feed-the-cat.md': task('Feed the cat of the station', priority='high')}})
    start = time.time()
    on_widget('^Refresh widget$').tap()
    on_widget('Feed the cat', 60)
    say(f'  refreshed in {time.time() - start:.0f} s, from a closed app')
    if not pid():
        raise Failed('the app did not run')
    shot('widget-refreshed')


@step('widget')
def the_arrow_turns():
    """From one picture to the next, on the pixels of the arrow. The light under the finger is too faint to count."""
    shell('settings put global animator_duration_scale 1')
    try:
        put_away()
        arrow = on_widget('^Refresh widget$')
        x, y = (arrow.left + arrow.right) // 2, (arrow.top + arrow.bottom) // 2
        many = range(12)
        shell(f'cd /data/local/tmp; screencap rest; input tap {x} {y}; ' + '; '.join(f'screencap turn{n}' for n in many) + '; sleep 3; screencap after', most=90)
        def lit(name):
            raw = subprocess.run(['adb', 'exec-out', 'cat', f'/data/local/tmp/{name}'], capture_output=True, timeout=60).stdout
            width, height = struct.unpack('<II', raw[:8])
            start = len(raw) - width * height * 4
            return {(i, j) for j in range(arrow.top, arrow.bottom) for i in range(arrow.left, arrow.right) if raw[start + (j * width + i) * 4 + 1] > 110}
        rest, after, turns = lit('rest'), lit('after'), [lit(f'turn{n}') for n in many]
        moved = [t for t in turns if len(t ^ rest) > len(rest) / 3]
        say(f'  {len(moved)} pictures of {len(turns)} with the arrow turned, {len({frozenset(t) for t in moved})} different')
        if not rest:
            raise Failed(f'no arrow in the picture, {arrow.left}-{arrow.right}, {arrow.top}-{arrow.bottom}')
        if len({frozenset(t) for t in moved}) < 2:
            raise Failed('the arrow of the widget did not turn')
        if len(after ^ rest) > len(rest) / 3:
            raise Failed('the arrow did not come back to its place')
    finally:
        shell('rm -f /data/local/tmp/rest /data/local/tmp/after /data/local/tmp/turn*; settings put global animator_duration_scale 0')


@step('widget')
def widget_by_itself():
    put_away()
    github('commit', {'message': 'agent: another task from elsewhere', 'files': {'tasks/feed-the-cat.md': task('Feed both cats of the station', priority='high')}})
    say('  ' + shell(f'cmd jobscheduler run -f {APP} 1').strip())
    on_widget('Feed both cats', 60)


@step('widget')
def tick_on_the_widget():
    put_away()
    before = len(commits())
    on_widget('^Done: Feed both cats').tap()
    time.sleep(1)
    shot('widget-ticked')
    change = saved('done task "Feed both cats', before, 90)
    if 'status: done' not in str(change['files']):
        raise Failed(change)
    wait('the line gone', lambda: not any('Feed both cats' in n.text for n in nodes()), 60)
    shot('widget-after-the-tick')


@step('widget')
def tick_without_a_network():
    github('state', {'offline': True})
    before = len(commits())
    on_widget('^Done: Return the tide gauge').tap()
    time.sleep(12)
    on_widget('^Refresh widget$').tap()
    time.sleep(12)
    shot('widget-ticked-offline')
    on_widget('Choose a cover', 5)
    put_away()
    github('state', {'offline': False})
    wait('the tick sent again', lambda: (shell(f'cmd jobscheduler run -f {APP} 3'), any('Return the tide gauge' in c['message'] for c in commits()[:len(commits()) - before]))[1], 90, 3)


@step('widget')
def sent_with_the_app_closed():
    before = len(commits())
    go('#/notes/' + quote(SLOW, safe=''))
    github('state', {'offline': True})
    into_the_text()
    write('Left in a tunnel. ')
    press('.editor-save')
    until("!document.querySelector('.editor-save') && !!find('.toast', 'Saved here')", 'the text kept on the phone')
    put_away()
    github('state', {'offline': False})
    say('  ' + shell(f'cmd jobscheduler run -f {APP} 1').strip())
    saved('edit note "Slow looking"', before, 90)


@step('widget')
def open_from_the_widget():
    def another_page_then(close):
        go('#/notes/' + quote('notes/permanent/Slow looking.md', safe=''))
        close()
        on_widget('Choose a cover', kind='TextView').tap()
        in_front('.Vault')
        until("document.querySelector('dialog.sheet[open] .sheet-title')?.textContent.trim() === 'Choose a cover for the spring issue'", 'the task open')
        time.sleep(1.5)
        if not js("document.querySelector('dialog.sheet[open] .sheet-title')?.textContent.trim() === 'Choose a cover for the spring issue'"):
            raise Failed('the task did not stay open')
    for close in home, put_away:
        another_page_then(close)
        shot('opened-from-the-widget')
        key('BACK')
        until("!document.querySelector('dialog[open]')", f'the task closed, after {close.__name__}')

    def only_the_pages():
        home()
        shell("su 0 sh -c 'kill -9 $(pgrep -f sandboxed_process)'")
        time.sleep(1)
        if not pid():
            raise Failed('the whole app stopped with its pages')
    another_page_then(only_the_pages)


def in_the_list(pattern):
    """On the widget, further down in its list if needed."""
    row = on_widget('Choose a cover')
    for _ in range(5):
        found = [n for n in nodes() if re.search(pattern, n.text) or re.search(pattern, n.about)]
        if found:
            return found[0]
        shell(f'input swipe {(row.left + row.right) // 2} {row.bottom} {(row.left + row.right) // 2} {row.top - 60} 500')
        time.sleep(1)
    raise Failed(f'{pattern!r} is not in the list of the widget')


@step('widget')
def put_away_a_reminder():
    put_away()
    github('commit', {'message': 'agent: two reminders for the phone', 'files': {'notes/fleeting/For the phone.md': '---\ntype: note\nkind: fleeting\nsource: agent\n---\nTwo of them.\n'}})
    on_widget('^Refresh widget$').tap()
    on_widget('^Assistant, .*Two reminders for the phone', 60)
    if titles := [n.text for n in nodes() if re.search('^TODAY|^ZEN|YOUR OWN PACE', n.text)]:
        raise Failed(titles)
    cross = in_the_list('^Put away: The spring tide')
    shot('widget-reminders')
    before = len(commits())
    cross.tap()
    time.sleep(1)
    shot('widget-put-away')
    wait('the line gone', lambda: not any('The spring tide' in n.text + n.about for n in nodes()), 12)
    change = saved('read a reminder', before, 90)
    note = ''.join(change['files'].values())
    if '- [x] The spring tide' not in note or '\n- [The quiet hour]' not in note:
        raise Failed(change)
    in_the_list('The quiet hour')
    shot('widget-after-put-away')
    on_widget('^Assistant, ').tap()
    in_front('.Vault')
    until("location.hash === '#/assistant'", 'the page of the assistant')
    home()


@step('widget')
def search_from_the_widget():
    put_away()
    on_widget('^Search the vault$').tap()
    in_front('.Search')
    see('Recent')
    wait('the keyboard', keyboard)
    write('tern')
    see(' results?$')
    time.sleep(.7)
    shot('widget-search')
    see('^Counting terns$').tap()
    in_front('.Vault')
    until("document.querySelector('h1.note-title')?.textContent === 'Counting terns'", 'the note open')
    home()
    on_widget('^Search the vault$').tap()
    in_front('.Search')
    wait('the keyboard', keyboard)
    write('harbour')
    key('ENTER')
    in_front('.Vault')
    until("location.hash.startsWith('#/search') && document.querySelector('.search-input')?.value === 'harbour'", 'the search in the pages')
    shot('search-in-the-pages')


# ---------------------------------------------------------------- the end

@step('widget')
def a_light_widget():
    app_settings()
    scroll_to('^Light$').tap()
    time.sleep(1)
    shot('app-settings-light')
    home()
    on_widget('Choose a cover')
    time.sleep(1)
    shot('widget-light')
    app_settings()
    scroll_to('^Dark$').tap()


@step('widget')
def live():
    set_live(True)
    shot('live')
    home()
    github('commit', {'message': 'agent: one more task from elsewhere', 'files': {'tasks/oil-the-hinge.md': task('Oil the hinge of the blue door', priority='high')}})
    on_widget('Oil the hinge', 60)
    set_live(False)


@step('widget')
def captures_with_live_on():
    set_live(True)
    go('#/today')
    before = len(commits())
    github('state', {'offline': True})
    capture('Seals on the sandbank')
    until("find('.toast', 'Saved to inbox')")
    capture('Which day has the lowest tide', 'to ')
    until("find('.toast', 'Sent to')")
    shot('captured-offline')
    github('state', {'offline': False})
    press('.nav-tools .sync')
    texts = ['Seals on the sandbank', 'Which day has the lowest tide']
    for text in texts:
        saved(text, before)
    time.sleep(25)  # long enough for the live sync to send them again, if it did
    for text in texts:
        made = [c for c in commits()[:len(commits()) - before] if any(text in str(body) for body in c['files'].values())]
        if len(made) != 1:
            raise Failed(f'{text!r} was sent {len(made)} times')
    set_live(False)


def set_live(on):
    app_settings()
    switch = scroll_to('^Live$', 'Switch')
    if switch.checked != on:
        switch.tap()
    wait('the live sync' if on else 'the end of the live sync', lambda: ('hyvault-sync' in shell(f'ps -T -p {pid().split()[0]}')) == on, 40)


def offer(app, name=''):
    """The latest release of hyvault holds this version, and the phone has seen it."""
    github('state', {'release': str(app.resolve()), 'version': re.search(r'[0-9.]+(?=[.]apk)', name or app.name)[0]})
    app_settings()
    scroll_to('^Refresh now$', 'Button').tap()
    time.sleep(3)
    for _ in range(9):
        swipe(up=False, part=.7)
    see('^Install the update$', 'Button')


def install():
    """Say yes to Android, and find the vault still open."""
    before = version()
    agree = see('(?i)^(update|install)$', 'Button', 60)
    time.sleep(.5)
    shot('update-asked')
    agree.tap()
    wait('the new version', lambda: version() > before, 60)
    say(f'  updated from {before} to {version()}')
    time.sleep(3)
    shot('updated')
    if 'Background activity launch blocked' in adb('logcat', '-d', binary=True).decode(errors='replace'):
        say('  "Background activity launch blocked" is in the log:')
        for line in {l[-700:] for l in adb('logcat', '-d', binary=True).decode(errors='replace').splitlines() if 'Background activity launch blocked' in l}:
            say('   ', line)
    vault()
    until("document.querySelector('main').textContent.includes('Choose a cover')", 'the vault, still connected')
    home()
    on_widget('Choose a cover')


@step('widget')
def an_update_by_someone_else():
    offer(newer.with_name('stranger.apk'), newer.name)
    see('^Install the update$', 'Button').tap()
    wait('a refusal', lambda: any('not signed by the maker' in text for text in toast()), 60, .2)
    shot('update-by-someone-else')
    in_front('.Setup')


@step('widget')
def update_from_the_settings():
    offer(newer)
    shot('update-ready')
    see('^Install the update$', 'Button').tap()
    see('(?i)install unknown apps|from this source', most=60)
    time.sleep(.5)
    shot('update-first-time')
    see('(?i)^cancel$', 'Button').tap()
    in_front('.Setup')
    shell(f'appops set {APP} REQUEST_INSTALL_PACKAGES allow')
    see('^Install the update$', 'Button').tap()
    see('(?i)^(update|install)$', 'Button', 60)
    see('(?i)^cancel$', 'Button').tap()
    in_front('.Setup')
    time.sleep(2)
    in_front('.Setup', 5)
    shot('update-refused')
    see('^Install the update$', 'Button').tap()
    install()


@step('widget')
def update_from_the_widget():
    offer(new)
    home()
    button = on_widget('^Download the hyvault update$')
    shot('widget-update')
    button.tap()
    install()
    github('state', {'release': ''})


def version():
    return int(re.search(r'versionCode=(\d+)', shell(f'dumpsys package {APP}'))[1])


@step('widget')
def disconnect():
    go('#/notes/' + quote('notes/fleeting/A map that forgets.md', safe=''))
    into_the_text()
    write('A draft of the first vault. ')
    until("Object.values(localStorage).join().includes('A draft of the first vault')", 'the draft kept')
    key('BACK')
    app_settings()
    scroll_to('^Disconnect$', 'Button').tap()
    see('Disconnect this phone')
    time.sleep(.5)
    shot('disconnect')
    see('^Disconnect$', 'Button').tap()
    see('Open your vault')
    time.sleep(2)
    shot('disconnected')
    home()
    on_widget('(?i)open hyvault to connect')
    shot('widget-disconnected')
    # a photo would be in the database of the pages
    kept = shell(f"run-as {APP} find . -size +60k -path '*IndexedDB*' 2>/dev/null").split()
    if kept:
        raise Failed(f'photos are still on the phone: {kept}')
    left = shell(f"run-as {APP} grep -rlE 'terns|tide gauge|draft of the first|github_pat' . 2>/dev/null").split()
    if left:
        raise Failed(f'something of the vault is still on the phone: {left}')


@step('widget')
def another_vault():
    launch()
    form('sam/other-vault', KEY)
    in_front('.Vault')
    settled()
    go('#/search?q=terns')
    until("document.querySelector('main').innerText.includes('Nothing for')", 'nothing of the first vault')
    go('#/search?q=alone')
    until("!!find('.note-row', 'Only this one')", 'the note of this one')
    if js("Object.values(localStorage).join().includes('first vault')"):
        raise Failed('the draft of the first vault is still there')
    shot('another-vault')


@step('widget')
def an_empty_vault():
    app_settings()
    scroll_to('^Change$', 'Button').tap()
    form('sam/empty-vault', KEY)
    in_front('.Vault')
    until("!!find('.notice', 'This repository is empty')", 'a word about it')
    shot('empty-vault')


def said():
    """What the pages wrote in the console, and what stopped the app."""
    log = adb('logcat', '-d', '-b', 'main,crash', binary=True).decode(errors='replace')
    (out / 'logcat.txt').write_text(log[-3_000_000:])
    console = re.findall(r'CONSOLE[:(]\d+\)?\] (.*appassets\.androidplatform\.net.*)', log)
    crashes = re.findall(rf'FATAL EXCEPTION.*\n.*Process: {re.escape(APP)}.*\n.*', log) + re.findall(rf'ANR in {re.escape(APP)}.*', log)
    return console, crashes


def say(*words):
    print(*words, flush=True)
    with open(out / 'report.txt', 'a') as report:
        print(*words, file=report)


def main():
    out.mkdir(parents=True, exist_ok=True)
    only = sys.argv[6:]
    server = subprocess.Popen(['node', str(HERE / 'github.mjs'), str(SERVER), REPO, KEY], stdout=open(out / 'github.txt', 'w'), stderr=subprocess.STDOUT)
    try:
        wait('the server', lambda: github('commits'))
        for setting in ['system accelerometer_rotation 0', 'system user_rotation 0', 'secure show_ime_with_hard_keyboard 1', 'secure disable_secure_windows 1',
                        'secure stylus_handwriting_enabled 0', 'global hide_error_dialogs 1']:  # crashes are read in the log
            shell(f'settings put {setting}')
        adb('logcat', '-G', '16M')
        adb('logcat', '-c')
        adb('install', '-r', str(old if part == 'widget' else new), most=180)
        for does in steps:
            name = does.__name__
            if only and name not in only:
                continue
            start, error = time.time(), None
            try:
                does()
            except Exception as problem:
                error = problem
                (out / f'{shots + 1:02}-FAILED-{name}.txt').write_text(traceback.format_exc() + '\n' + '\n'.join(map(str, focus() + toast()))
                    + '\n' + shell("dumpsys window | grep -iE 'type=(ITYPE_)?ime|apr=' | head -30; dumpsys input_method | grep -i shown; dumpsys notification | grep -i -A3 toast | head -30"))
                try:
                    shot(f'FAILED-{name}')
                    for page in ["document.querySelector('main')?.innerText", 'location.href']:
                        say('  ', str(js(page))[:300].replace('\n', ' | '))
                except Exception as also:
                    say('  ', str(also)[:200])
                github('state', {'offline': False, 'status': 0})
                shell('cmd window user-rotation lock 0')
            results.append((name, error))
            lost = error and does is the_right_key
            say(f'{"FAILED" if error else "ok":7}{name}  {time.time() - start:.0f} s' + (f'\n       {error}' if error else ''))
            if lost:
                break
        console, crashes = said()
        for line in dict.fromkeys(console + crashes):
            say('app says:', line[:400])
        failed = [name for name, error in results if error]
        say(f'{len(results) - len(failed)} of {len(results)} steps, {len(set(console))} messages in the console, {len(crashes)} crashes')
        sys.exit(bool(failed or console or crashes))
    finally:
        server.terminate()


if __name__ == '__main__':
    main()
