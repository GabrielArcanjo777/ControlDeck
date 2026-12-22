"""Roda o desktop_bridge.py de verdade com um Windows de mentira: uma janela, um campo e um botao Pagar."""
import runpy, sys, types
from pathlib import Path
from types import SimpleNamespace as NS

RECT = NS(left=10, top=10, right=110, bottom=60)

def module(name, **items):
    m = types.ModuleType(name)
    m.__dict__.update(items)
    sys.modules[name] = m
    return m

class Control:
    def __init__(self, name, kind, auto_id):
        self.name = name
        self.element_info = NS(control_type=kind, automation_id=auto_id, class_name='', runtime_id=[auto_id])
    def window_text(self): return self.name
    def rectangle(self): return RECT
    def is_enabled(self): return True
    def is_visible(self): return True
    def set_focus(self): pass
    def wrapper_object(self): return self

FIELD, PAY = Control('Valor', 'Edit', 'valor'), Control('Pagar', 'Button', 'ok')

class Window:
    handle = 7
    title = 'Loja'
    def window_text(self): return self.title
    def rectangle(self): return RECT
    def windows(self): return [self]
    def connect(self, handle): return self
    def window(self, handle): return self
    def descendants(self, control_type=None): return [FIELD, PAY]
    def child_window(self, auto_id=None, **_): return next(c for c in (FIELD, PAY) if c.element_info.automation_id == auto_id)

window = Window()

def send_keys(keys, **_): window.title = f'Loja {keys}'  # o titulo mostra que a tecla saiu

class Screen:
    monitors = [None, {'left': 0, 'top': 0, 'width': 800, 'height': 600}]
    def __enter__(self): return self
    def __exit__(self, *_): pass
    def grab(self, _): return NS(rgb=b'', size=(1, 1))

module('mss', mss=Screen).tools = module('mss.tools', to_png=lambda _rgb, _size, output: Path(output).write_bytes(b'\x89PNG'))
module('win32con')
module('win32gui', IsWindow=lambda _: True, GetWindowRect=lambda _: (10, 10, 110, 60))
module('pywinauto', Desktop=lambda **_: window, Application=lambda **_: window, mouse=NS())
module('pywinauto.keyboard', send_keys=send_keys)
runpy.run_path(str(Path(__file__).resolve().parents[1] / 'src' / 'desktop_bridge.py'), run_name='__main__')
