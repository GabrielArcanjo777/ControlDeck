const { ControlDeckError } = require('./errors');

const IMPORTANT_WORDS = [
  'submit','send','confirm','purchase','buy','pay','payment','checkout','delete','remove','accept','sign','publish','post','apply','proposal','bid','hire','order','transfer','withdraw',
  'enviar','confirmar','comprar','pagar','pagamento','excluir','apagar','aceitar','assinar','publicar','candidatar','proposta','contratar','pedido','transferir','sacar','finalizar'
];

function norm(v='') {
  return String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
}

function requireUnique(count, meta={}) {
  if (count === 0) throw new ControlDeckError('TARGET_NOT_FOUND','No matching target found',meta);
  if (count > 1) throw new ControlDeckError('TARGET_AMBIGUOUS',`Expected exactly one target, found ${count}`,meta);
}

function assertSafeDesktopRect(rect, monitor) {
  const [l,t,r,b] = rect.map(Number);
  const ml=Number(monitor.left), mt=Number(monitor.top), mr=ml+Number(monitor.width), mb=mt+Number(monitor.height);
  if (![l,t,r,b,ml,mt,mr,mb].every(Number.isFinite) || r <= l || b <= t) {
    throw new ControlDeckError('BAD_RECT','Invalid desktop rectangle',{rect,monitor});
  }
  if (l < ml || t < mt || r > mr || b > mb) {
    throw new ControlDeckError('UNSAFE_MONITOR','Desktop target is outside safe monitor',{rect,monitor});
  }
}

function requireObservation(action, currentObservationId, required=false) {
  if (required && !action.observationId) {
    throw new ControlDeckError('OBSERVATION_REQUIRED','Current observationId is required for this action');
  }
  if (action.observationId && action.observationId !== currentObservationId) {
    throw new ControlDeckError('STALE_OBSERVATION','Action was created from an outdated observation',{expected:currentObservationId,got:action.observationId});
  }
}

function fingerprintMatches(expected={}, actual={}) {
  for (const key of ['tag','aria','placeholder','role','type']) {
    if (norm(expected[key]) && norm(expected[key]) !== norm(actual[key])) return false;
  }
  // Campo muda de texto quando é preenchido; botão ou link que ganhou texto virou outro alvo.
  const clickable = ['a','button'].includes(norm(expected.tag)) || norm(expected.role) === 'button';
  const compareText = norm(expected.text) || (clickable && expected.text !== undefined);
  if (compareText && norm(expected.text) !== norm(actual.text)) return false;
  return true;
}

function classifyTarget(info={}, action={}) {
  if (!['click','press'].includes(action.op)) return 'LOW_RISK_WRITE';
  const semantic = norm([
    action.name, action.text, action.key,
    info.text, info.aria, info.placeholder, info.role, info.type
  ].filter(Boolean).join(' '));
  return IMPORTANT_WORDS.some(k => semantic.includes(norm(k))) ? 'IMPORTANT_WRITE' : 'LOW_RISK_WRITE';
}

module.exports = {
  requireUnique,
  assertSafeDesktopRect,
  requireObservation,
  fingerprintMatches,
  classifyTarget,
  norm,
};
