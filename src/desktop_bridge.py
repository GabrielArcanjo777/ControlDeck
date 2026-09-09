import json, sys, time, traceback
from pathlib import Path
import mss, mss.tools
import win32con, win32gui
from pywinauto import Desktop, Application

OUT = Path(r'D:\ControlDeck\data')
OUT.mkdir(parents=True, exist_ok=True)


def monitors():
    with mss.mss() as s:
        return [
            {'index': i, **{k: int(m[k]) for k in ('left','top','width','height')}}
            for i, m in enumerate(s.monitors[1:], 1)
        ]


def safe_monitor():
    ms = monitors()
    return max(ms, key=lambda m: m['left']) if ms else {
        'left': 0, 'top': 0, 'width': 1280, 'height': 720, 'index': 1
    }


def rect_is_safe(rect):
    m = safe_monitor()
    cx = (rect[0] + rect[2]) / 2
    cy = (rect[1] + rect[3]) / 2
    return m['left'] <= cx < m['left'] + m['width'] and m['top'] <= cy < m['top'] + m['height']
def windows():
    out = []
    for w in Desktop(backend='uia').windows():
        try:
            r = w.rectangle()
            title = w.window_text().strip()
            if not title:
                continue
            rect = [int(r.left), int(r.top), int(r.right), int(r.bottom)]
            out.append({
                'handle': int(w.handle), 'title': title,
                'rect': rect, 'safe': rect_is_safe(rect)
            })
        except Exception:
            pass
    return out[:250]


def find_window(q):
    q = str(q).lower()
    matches = [w for w in windows() if q in w['title'].lower()]
    if not matches:
        raise RuntimeError(f'Window not found: {q}')
    matches.sort(key=lambda w: (not w['safe'], len(w['title'])))
    return matches[0]


def require_safe(w, allow_unsafe=False):
    if not w['safe'] and not allow_unsafe:
        raise RuntimeError(f'Blocked: window is outside safe monitor: {w["title"]}')
    return w
def focus(title, allow_unsafe=False):
    w = require_safe(find_window(title), allow_unsafe)
    h = w['handle']
    if win32gui.IsIconic(h):
        win32gui.ShowWindow(h, win32con.SW_RESTORE)
    win32gui.SetForegroundWindow(h)
    return w


def move(title, x=None, y=None, width=None, height=None, safe=True):
    w = find_window(title)
    h = w['handle']
    m = safe_monitor() if safe else {'left': 0, 'top': 0, 'width': 1600, 'height': 900}
    x = int(m['left'] if x is None else x)
    y = int(m['top'] if y is None else y)
    width = int(m['width'] if width is None else width)
    height = int(m['height'] if height is None else height)
    if safe:
        x = max(m['left'], min(x, m['left'] + m['width'] - max(160, width)))
        y = max(m['top'], min(y, m['top'] + m['height'] - max(100, height)))
        width = min(width, m['width'])
        height = min(height, m['height'])
    win32gui.SetWindowPos(h, win32con.HWND_TOP, x, y, width, height, win32con.SWP_SHOWWINDOW)
    return {'handle': h, 'rect': [x, y, x + width, y + height], 'safe': safe}
def app_root(title, allow_unsafe=False):
    w = require_safe(find_window(title), allow_unsafe)
    app = Application(backend='uia').connect(handle=w['handle'])
    return w, app.window(handle=w['handle'])


def controls(title, limit=160, allow_unsafe=False):
    w, root = app_root(title, allow_unsafe)
    out = []
    for i, c in enumerate(root.descendants()[:int(limit)]):
        try:
            r = c.rectangle()
            out.append({
                'ref': f'u{i+1}',
                'name': c.window_text().strip()[:160],
                'control_type': c.element_info.control_type or '',
                'automation_id': c.element_info.automation_id or '',
                'enabled': bool(c.is_enabled()),
                'visible': bool(c.is_visible()),
                'rect': [int(r.left), int(r.top), int(r.right), int(r.bottom)],
            })
        except Exception:
            pass
    return {'window': w, 'items': out}


def resolve_control(root, name=None, automation_id=None, control_type=None):
    kw = {}
    if name is not None: kw['title'] = name
    if automation_id: kw['auto_id'] = automation_id
    if control_type: kw['control_type'] = control_type
    if not kw: raise RuntimeError('name, automation_id or control_type required')
    return root.child_window(**kw)
def click_control(title, name=None, automation_id=None, control_type=None, allow_unsafe=False):
    _, root = app_root(title, allow_unsafe)
    spec = resolve_control(root, name, automation_id, control_type)
    spec.wait('exists enabled visible', timeout=3)
    wrapper = spec.wrapper_object()
    try:
        wrapper.invoke()
    except Exception:
        wrapper.click_input()
    return True


def set_value(title, value, name=None, automation_id=None, control_type='Edit', allow_unsafe=False):
    _, root = app_root(title, allow_unsafe)
    spec = resolve_control(root, name, automation_id, control_type)
    spec.wait('exists enabled visible', timeout=3)
    wrapper = spec.wrapper_object()
    text = str(value)
    if hasattr(wrapper, 'set_edit_text'):
        wrapper.set_edit_text(text)
    elif hasattr(wrapper, 'set_value'):
        wrapper.set_value(text)
    else:
        raise RuntimeError('Control does not support direct value setting')
    return True


def screenshot(monitor=None):
    with mss.mss() as s:
        ms = monitors()
        mon = safe_monitor() if monitor is None else next((m for m in ms if m['index'] == int(monitor)), safe_monitor())
        raw = s.grab({'left': mon['left'], 'top': mon['top'], 'width': mon['width'], 'height': mon['height']})
        path = OUT / 'desktop.png'
        mss.tools.to_png(raw.rgb, raw.size, output=str(path))
        return str(path)
def handle(a):
    op = a.get('op')
    if op == 'monitors': return monitors()
    if op == 'windows': return windows()
    if op == 'focus': return focus(a['title'], a.get('allowUnsafe', False))
    if op == 'move': return move(a['title'], a.get('x'), a.get('y'), a.get('width'), a.get('height'), a.get('safe', True))
    if op == 'controls': return controls(a['title'], a.get('limit', 160), a.get('allowUnsafe', False))
    if op == 'click': return click_control(a['title'], a.get('name'), a.get('automation_id'), a.get('control_type'), a.get('allowUnsafe', False))
    if op == 'setValue': return set_value(a['title'], a.get('value', ''), a.get('name'), a.get('automation_id'), a.get('control_type', 'Edit'), a.get('allowUnsafe', False))
    if op == 'screenshot': return screenshot(a.get('monitor'))
    raise RuntimeError(f'Unknown desktop op: {op}')


def reply(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + '\n')
    sys.stdout.flush()


for line in sys.stdin:
    line = line.strip()
    if not line:
        continue
    started = time.perf_counter()
    try:
        req = json.loads(line)
        result = handle(req.get('action', {}))
        reply({'id': req.get('id'), 'ok': True, 'ms': round((time.perf_counter()-started)*1000, 1), 'result': result})
    except Exception as e:
        reply({'id': req.get('id') if 'req' in locals() else None, 'ok': False, 'error': str(e), 'trace': traceback.format_exc(limit=2), 'ms': round((time.perf_counter()-started)*1000, 1)})
