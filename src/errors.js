class ControlDeckError extends Error {
  constructor(code, message, details={}) { super(message); this.name='ControlDeckError'; this.code=code; this.details=details; }
}
module.exports = { ControlDeckError };
