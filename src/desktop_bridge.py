import json, os, sys, time, traceback, uuid, unicodedata
from pathlib import Path
import mss
import mss.tools
import win32con, win32gui
from pywinauto import Desktop, Application, mouse
from pywinauto.keyboard import send_keys

OUT = Path(os.environ.get('CONTROLDECK_DESKTOP_DATA') or Path(__file__).resolve().parents[1]/'data'/'desktop').resolve()
OUT.mkdir(parents=True, exist_ok=True)
state = {'observation_id': None, 'windows': {}, 'controls': {}}
IMPORTANT_WORDS = [
    'submit','send','confirm','purchase','buy','pay','payment','checkout','delete','remove','accept','sign','publish','post','apply','proposal','bid','hire','order','transfer','withdraw',
    'enviar','confirmar','comprar','pagar','pagamento','excluir','apagar','aceitar','assinar','publicar','candidatar','proposta','contratar','pedido','transferir','sacar','finalizar'
]

def new_id(prefix): return f"{prefix}_{uuid.uuid4().hex[:12]}"

def norm(v=''):
    s=unicodedata.normalize('NFD',str(v)).encode('ascii','ignore').decode('ascii')
    return s.lower().strip()

def monitors():
    with mss.mss() as s:
        return [{'index':i, **{k:int(m[k]) for k in ('left','top','width','height')}} for i,m in enumerate(s.monitors[1:],1)]

def safe_monitor():
    ms=monitors()
    if not ms: return {'index':1,'left':0,'top':0,'width':1280,'height':720}
    return max(ms,key=lambda m:m['left'])

def rect_inside(rect, mon, tolerance=8):
    l,t,r,b=map(int,rect); ml,mt=mon['left'],mon['top']; mr=ml+mon['width']; mb=mt+mon['height']
    # Shared edge toward the protected left monitor is strict; only outer top/right/bottom window chrome gets tolerance.
    return r>l and b>t and l>=ml and t>=mt-tolerance and r<=mr+tolerance and b<=mb+tolerance

def clamp_rect(x,y,w,h,mon):
    w=max(100,min(int(w),mon['width'])); h=max(100,min(int(h),mon['height']))
    x=max(mon['left'],min(int(x),mon['left']+mon['width']-w)); y=max(mon['top'],min(int(y),mon['top']+mon['height']-h))
    return [x,y,x+w,y+h]

def window_rect(handle):
    return list(map(int,win32gui.GetWindowRect(handle)))

def observe_windows():
    obs=new_id('dobs'); wins={}; items=[]; mon=safe_monitor()
    for w in Desktop(backend='uia').windows():
        try:
            title=w.window_text().strip(); r=w.rectangle(); rect=[r.left,r.top,r.right,r.bottom]
            if not title: continue
            ref=new_id('win')
            rec={'ref':ref,'handle':int(w.handle),'title':title,'rect':rect,'safe':rect_inside(rect,mon),'observation_id':obs}
            wins[ref]=rec; items.append(rec.copy())
        except Exception: pass
    state['observation_id']=obs; state['windows']=wins; state['controls']={}
    return {'observationId':obs,'safeMonitor':mon,'windows':items}

def get_window(ref, observation_id=None, require_safe=True):
    if not observation_id or observation_id!=state['observation_id']: raise RuntimeError('STALE_DESKTOP_OBSERVATION')
    rec=state['windows'].get(ref)
    if not rec: raise RuntimeError('UNKNOWN_WINDOW_REF')
    if not win32gui.IsWindow(rec['handle']): raise RuntimeError('STALE_WINDOW_REF')
    rect=window_rect(rec['handle']); mon=safe_monitor(); safe=rect_inside(rect,mon)
    rec['rect']=rect; rec['safe']=safe
    if require_safe and not safe: raise RuntimeError('UNSAFE_MONITOR')
    return rec

def runtime_id_of(info):
    try:
        rid=info.runtime_id
        return list(rid) if rid else []
    except Exception:
        return []

def control_fingerprint(c):
    info=c.element_info; r=c.rectangle()
    return {
        'name':c.window_text().strip(),
        'controlType':info.control_type or '',
        'automationId':info.automation_id or '',
        'className':getattr(info,'class_name','') or '',
        'runtimeId':runtime_id_of(info),
        'rect':[r.left,r.top,r.right,r.bottom],
        'enabled':bool(c.is_enabled()),
        'visible':bool(c.is_visible()),
    }

def observe_controls(window_ref, observation_id):
    rec=get_window(window_ref,observation_id,True)
    app=Application(backend='uia').connect(handle=rec['handle']); root=app.window(handle=rec['handle'])
    controls={}; items=[]; mon=safe_monitor()
    for c in root.descendants()[:300]:
        try:
            item=control_fingerprint(c)
            if not rect_inside(item['rect'],mon): continue
            ref=new_id('ctl'); item.update({'ref':ref,'windowRef':window_ref,'observation_id':observation_id})
            controls[ref]=item; items.append(item.copy())
        except Exception: pass
    state['controls']={k:v for k,v in state['controls'].items() if v.get('windowRef')!=window_ref}
    state['controls'].update(controls)
    return {'observationId':observation_id,'windowRef':window_ref,'controls':items}

def find_controls(window_ref, observation_id, control_type=None, automation_id=None, name=None, exact=True, limit=20, include_offscreen=False):
    rec=get_window(window_ref,observation_id,True)
    app=Application(backend='uia').connect(handle=rec['handle']); root=app.window(handle=rec['handle'])
    mon=safe_monitor(); source=[]
    if automation_id:
        try:
            source=[root.child_window(auto_id=automation_id,control_type=control_type).wrapper_object()]
        except Exception:
            source=[]
    elif name and exact:
        try:
            source=[root.child_window(title=name,control_type=control_type).wrapper_object()]
        except Exception:
            source=[]
    else:
        source=root.descendants(control_type=control_type) if control_type else root.descendants()
    found=[]
    for c in source:
        try:
            item=control_fingerprint(c)
            if automation_id and item.get('automationId')!=automation_id: continue
            if name:
                a=norm(item.get('name')); b=norm(name)
                if (a!=b if exact else b not in a): continue
            if not include_offscreen and not rect_inside(item['rect'],mon): continue
            ref=new_id('ctl'); item.update({'ref':ref,'windowRef':window_ref,'observation_id':observation_id})
            state['controls'][ref]=item; found.append(item.copy())
            if len(found)>=int(limit): break
        except Exception: pass
    return {'observationId':observation_id,'windowRef':window_ref,'controls':found}

def scroll_control(ref, observation_id):
    c=get_control(ref,observation_id)
    w=get_window(c['windowRef'],observation_id,True)
    app=Application(backend='uia').connect(handle=w['handle']); root=app.window(handle=w['handle'])
    if c.get('automationId'):
        wrapper=root.child_window(auto_id=c['automationId'],control_type=c.get('controlType')).wrapper_object()
    else:
        source=root.descendants(control_type=c.get('controlType')) if c.get('controlType') else root.descendants()
        hits=[]
        for wrapper in source:
            try:
                actual=control_fingerprint(wrapper)
                if c.get('runtimeId') and actual.get('runtimeId')==c.get('runtimeId'): hits.append(wrapper)
                elif not c.get('runtimeId') and same_fingerprint(c,actual): hits.append(wrapper)
            except Exception: pass
        if len(hits)!=1: raise RuntimeError('AMBIGUOUS_OR_STALE_CONTROL')
        wrapper=hits[0]
    try: wrapper.iface_scroll_item.ScrollIntoView()
    except Exception: raise RuntimeError('SCROLL_UNAVAILABLE')
    actual=control_fingerprint(wrapper)
    if not rect_inside(actual['rect'],safe_monitor()): raise RuntimeError('SCROLL_DID_NOT_REACH_SAFE_VIEW')
    c.update(actual)
    return c.copy()

def get_control(ref, observation_id):
    if not observation_id or observation_id!=state['observation_id']: raise RuntimeError('STALE_DESKTOP_OBSERVATION')
    c=state['controls'].get(ref)
    if not c: raise RuntimeError('UNKNOWN_CONTROL_REF')
    get_window(c['windowRef'],observation_id,True)
    return c

def same_fingerprint(expected, actual):
    for k in ('name','controlType','automationId','className'):
        if norm(expected.get(k)) and norm(expected.get(k))!=norm(actual.get(k)): return False
    if expected.get('runtimeId') and expected.get('runtimeId')!=actual.get('runtimeId'): return False
    return True

def resolve_control_runtime(c):
    w=get_window(c['windowRef'],c['observation_id'],True)
    app=Application(backend='uia').connect(handle=w['handle']); root=app.window(handle=w['handle'])
    candidates=[]
    if c.get('automationId'):
        try:
            wrapper=root.child_window(auto_id=c['automationId'],control_type=c.get('controlType')).wrapper_object()
            candidates=[(wrapper,control_fingerprint(wrapper))]
        except Exception:
            candidates=[]
    else:
        source=root.descendants(control_type=c.get('controlType')) if c.get('controlType') else root.descendants()
        for wrapper in source[:500]:
            try:
                actual=control_fingerprint(wrapper)
                if c.get('runtimeId') and actual.get('runtimeId')==c.get('runtimeId'): candidates.append((wrapper,actual))
                elif not c.get('runtimeId') and same_fingerprint(c,actual): candidates.append((wrapper,actual))
            except Exception: pass
    if len(candidates)==0: raise RuntimeError('STALE_CONTROL_REF')
    if len(candidates)>1: raise RuntimeError('AMBIGUOUS_CONTROL_RUNTIME')
    wrapper,actual=candidates[0]
    if not same_fingerprint(c,actual): raise RuntimeError('CONTROL_CHANGED')
    if not actual['enabled'] or not actual['visible']: raise RuntimeError('CONTROL_NOT_ACTIONABLE')
    if not rect_inside(actual['rect'],safe_monitor()): raise RuntimeError('CONTROL_MOVED_OUTSIDE_SAFE_MONITOR')
    return wrapper,actual

def is_important(actual):
    semantic=norm(' '.join([actual.get('name',''),actual.get('controlType',''),actual.get('automationId','')]))
    return any(norm(k) in semantic for k in IMPORTANT_WORDS)

def capture_desktop(window_ref, observation_id, rules):
    stored=state['windows'].get(window_ref)
    if not stored: raise RuntimeError('UNKNOWN_WINDOW_REF')
    alive=win32gui.IsWindow(stored['handle'])
    snap={'alive':alive,'title':'','names':[]}
    if alive:
        rec=get_window(window_ref,observation_id,True)
        app=Application(backend='uia').connect(handle=rec['handle']); root=app.window(handle=rec['handle'])
        snap['title']=root.window_text()
        for c in root.descendants()[:500]:
            try: snap['names'].append(c.window_text().strip())
            except Exception: pass
    return snap

def has_strong_desktop_validation(rules):
    strong={'window_closed','window_title_changed','control_name_appeared','control_name_disappeared'}
    return any((r or {}).get('type') in strong for r in (rules or []))

def validate_desktop(window_ref, observation_id, rules, baseline=None):
    if not observation_id or observation_id!=state['observation_id']: raise RuntimeError('STALE_DESKTOP_OBSERVATION')
    stored=state['windows'].get(window_ref)
    if not stored: raise RuntimeError('UNKNOWN_WINDOW_REF')
    baseline=baseline or {'alive':None,'title':'','names':[]}
    alive=win32gui.IsWindow(stored['handle'])
    title=''; names=[]
    if alive:
        rec=get_window(window_ref,observation_id,True)
        app=Application(backend='uia').connect(handle=rec['handle']); root=app.window(handle=rec['handle'])
        title=root.window_text()
        for c in root.descendants()[:500]:
            try: names.append(c.window_text().strip())
            except Exception: pass
    for rule in rules or []:
        t=rule.get('type'); value=str(rule.get('value',''))
        before_present=any(value in n for n in baseline.get('names',[]))
        now_present=any(value in n for n in names)
        if t=='window_closed':
            if baseline.get('alive') is not True or alive: raise RuntimeError('VALIDATION_FAILED:window_closed')
        elif t=='window_title_changed':
            if baseline.get('alive') is not True or not alive or title==baseline.get('title',''): raise RuntimeError('VALIDATION_FAILED:window_title_changed')
            if rule.get('contains') and str(rule['contains']) not in title: raise RuntimeError('VALIDATION_FAILED:window_title_changed_contains')
        elif t=='control_name_appeared':
            if before_present or not now_present: raise RuntimeError('VALIDATION_FAILED:control_name_appeared')
        elif t=='control_name_disappeared':
            if not before_present or now_present: raise RuntimeError('VALIDATION_FAILED:control_name_disappeared')
        elif t=='window_title_contains':
            if not alive or value not in title: raise RuntimeError('VALIDATION_FAILED:window_title_contains')
        elif t=='control_name_present':
            if not now_present: raise RuntimeError('VALIDATION_FAILED:control_name_present')
        elif t=='control_name_absent':
            if now_present: raise RuntimeError('VALIDATION_FAILED:control_name_absent')
        elif t=='window_safe':
            get_window(window_ref,observation_id,True)
        else:
            raise RuntimeError(f'UNKNOWN_VALIDATOR:{t}')
    return True

def focus_window(ref, observation_id):
    w=get_window(ref,observation_id,True); h=w['handle']
    if win32gui.IsIconic(h): win32gui.ShowWindow(h,win32con.SW_RESTORE)
    win32gui.SetForegroundWindow(h)
    # Re-check after focus/restore because Windows may reposition a window.
    get_window(ref,observation_id,True)
    return True

def scroll_page(window_ref, observation_id, direction='down', count=1, step='large'):
    w=get_window(window_ref,observation_id,True)
    app=Application(backend='uia').connect(handle=w['handle']); root=app.window(handle=w['handle'])
    direction=str(direction).lower(); count=max(1,min(int(count),5))
    step=str(step).lower()
    amount=(4 if direction=='down' else 1) if step=='small' else (3 if direction=='down' else 0)
    for _ in range(count):
        done=False
        try:
            doc=root.child_window(auto_id='RootWebArea',control_type='Document').wrapper_object()
            doc.iface_scroll.Scroll(2,amount); done=True
        except Exception: pass
        if not done:
            r=window_rect(w['handle']); mon=safe_monitor()
            left=max(r[0],mon['left']); right=min(r[2],mon['left']+mon['width'])
            top=max(r[1],mon['top']); bottom=min(r[3],mon['top']+mon['height'])
            x=(left+right)//2; y=(top+bottom)//2
            mouse.scroll(coords=(x,y),wheel_dist=(-6 if direction=='down' else 6))
    return {'direction':direction,'count':count,'step':step}

def press_nav_key(window_ref, observation_id, key):
    allowed={'PGDN':'{PGDN}','PGUP':'{PGUP}','HOME':'{HOME}','END':'{END}'}
    k=str(key).upper()
    if k not in allowed: raise RuntimeError('KEY_NOT_ALLOWED')
    focus_window(window_ref,observation_id)
    send_keys(allowed[k],pause=0.01)
    return {'key':k}

def move_window(ref, observation_id, x=None,y=None,width=None,height=None):
    w=get_window(ref,observation_id,True); mon=safe_monitor(); r=window_rect(w['handle'])
    width=width or (r[2]-r[0]); height=height or (r[3]-r[1]); x=mon['left'] if x is None else x; y=mon['top'] if y is None else y
    l,t,rr,bb=clamp_rect(x,y,width,height,mon)
    win32gui.SetWindowPos(w['handle'],win32con.HWND_TOP,l,t,rr-l,bb-t,win32con.SWP_SHOWWINDOW)
    final=window_rect(w['handle'])
    if not rect_inside(final,mon): raise RuntimeError('WINDOW_MOVE_ESCAPED_SAFE_MONITOR')
    return {'rect':final,'safeMonitor':mon}

def click_control(ref, observation_id, confirmed=False, validators=None, forced_important=False, physical=False, post_delay_ms=0):
    c=get_control(ref,observation_id); wrapper,actual=resolve_control_runtime(c)
    important=bool(forced_important) or is_important(actual)
    if important:
        if not confirmed: raise RuntimeError('CONFIRMATION_REQUIRED')
        if not validators or not has_strong_desktop_validation(validators): raise RuntimeError('VALIDATION_REQUIRED')
    baseline=capture_desktop(c['windowRef'],observation_id,validators) if validators else None
    if physical:
        focus_window(c['windowRef'],observation_id)
        wrapper,actual=resolve_control_runtime(c)
        r=actual['rect']; mon=safe_monitor()
        if not rect_inside(r,mon): raise RuntimeError('CONTROL_OUTSIDE_SAFE_MONITOR')
        x=(r[0]+r[2])//2; y=(r[1]+r[3])//2
        mouse.click(coords=(x,y))
    else:
        try: wrapper.invoke()
        except Exception: wrapper.click_input()
    if post_delay_ms: time.sleep(min(max(int(post_delay_ms),0),2000)/1000.0)
    if validators: validate_desktop(c['windowRef'],observation_id,validators,baseline)
    return True

def press_control(ref, observation_id, key, confirmed=False, validators=None, forced_important=False):
    allowed={'ENTER':'{ENTER}','TAB':'{TAB}','ESC':'{ESC}'}
    k=str(key).upper()
    if k not in allowed: raise RuntimeError('KEY_NOT_ALLOWED')
    c=get_control(ref,observation_id); wrapper,actual=resolve_control_runtime(c)
    # Enter aciona o controle, entao vale a mesma regra do clique.
    if k=='ENTER' and (forced_important or is_important(actual)):
        if not confirmed: raise RuntimeError('CONFIRMATION_REQUIRED')
        if not validators or not has_strong_desktop_validation(validators): raise RuntimeError('VALIDATION_REQUIRED')
    baseline=capture_desktop(c['windowRef'],observation_id,validators) if validators else None
    wrapper.set_focus(); send_keys(allowed[k],pause=0.01)
    if validators: validate_desktop(c['windowRef'],observation_id,validators,baseline)
    return {'key':k,'target':actual.get('automationId') or actual.get('name')}

def fill_control(ref, observation_id, value):
    c=get_control(ref,observation_id); wrapper,actual=resolve_control_runtime(c)
    if actual.get('controlType') not in ('Edit','Document'): raise RuntimeError('CONTROL_NOT_EDITABLE')
    wrapper.set_edit_text(str(value)); return True

def screenshot(observation_id=None):
    if observation_id and observation_id!=state['observation_id']: raise RuntimeError('STALE_DESKTOP_OBSERVATION')
    mon=safe_monitor()
    with mss.mss() as s:
        raw=s.grab({'left':mon['left'],'top':mon['top'],'width':mon['width'],'height':mon['height']})
        sid=new_id('dshot'); path=OUT/f'{sid}.png'; mss.tools.to_png(raw.rgb,raw.size,output=str(path))
        return {'screenshotId':sid,'observationId':state['observation_id'],'path':str(path),'monitor':mon}

def handle(a):
    op=a.get('op')
    if op=='observe_windows': return observe_windows()
    if op=='observe_controls': return observe_controls(a['windowRef'],a['observationId'])
    if op=='find_controls': return find_controls(a['windowRef'],a['observationId'],a.get('controlType'),a.get('automationId'),a.get('name'),a.get('exact',True),a.get('limit',20),a.get('includeOffscreen',False))
    if op=='scroll_control': return scroll_control(a['ref'],a['observationId'])
    if op=='focus': return focus_window(a['windowRef'],a['observationId'])
    if op=='move': return move_window(a['windowRef'],a['observationId'],a.get('x'),a.get('y'),a.get('width'),a.get('height'))
    if op=='press_nav': return press_nav_key(a['windowRef'],a['observationId'],a.get('key'))
    if op=='scroll_page': return scroll_page(a['windowRef'],a['observationId'],a.get('direction','down'),a.get('count',1),a.get('step','large'))
    if op=='click': return click_control(a['ref'],a['observationId'],bool(a.get('__confirmedByServer')),a.get('validate'),a.get('risk')=='IMPORTANT_WRITE',bool(a.get('physical')),a.get('postDelayMs',0))
    if op=='fill': return fill_control(a['ref'],a['observationId'],a.get('value',''))
    if op=='press_control': return press_control(a['ref'],a['observationId'],a.get('key'),bool(a.get('__confirmedByServer')),a.get('validate'),a.get('risk')=='IMPORTANT_WRITE')
    if op=='screenshot': return screenshot(a.get('observationId'))
    if op=='monitors': return monitors()
    raise RuntimeError(f'UNKNOWN_DESKTOP_OP:{op}')

def reply(obj): sys.stdout.write(json.dumps(obj,ensure_ascii=True)+'\n'); sys.stdout.flush()

def main():
    for line in sys.stdin:
        line=line.strip()
        if not line: continue
        started=time.perf_counter(); req=None
        try:
            req=json.loads(line); result=handle(req.get('action',{})); reply({'id':req.get('id'),'ok':True,'ms':round((time.perf_counter()-started)*1000,1),'result':result})
        except Exception as e:
            reply({'id':req.get('id') if req else None,'ok':False,'error':str(e),'trace':traceback.format_exc(limit=2),'ms':round((time.perf_counter()-started)*1000,1)})

if __name__=='__main__':
    main()
