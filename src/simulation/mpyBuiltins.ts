// The names MicroPython binds as builtins, for the undefined-name notice: a read of one is never a NameError.
//
// Derived, not hand-written: every name in the "Functions and types" and "Exceptions" sections of
// https://docs.micropython.org/en/latest/library/builtins.html, fetched 2026-12-05 (80 names). A hand list standing in for this
// rule is what produced false notices for compile, delattr and ascii-shaped names before.
//
// Two stated limits. MicroPython builds are configurable, so a name here can be absent from a particular build: reading it is
// then a NameError in that build and this simulator stays silent (a false silence, chosen over a false notice). And a name the
// docs do not list is not exempt, so it gets the notice: vars, breakpoint, help, __import__ and __file__ are the examples, since
// the page does not list them (that is this file's reading of the page, not a check against a real build). `__name__` is bound by the module itself rather than by builtins, so it is added by the runtime.
export const MPY_BUILTIN_NAMES: ReadonlySet<string> = new Set([
  'AssertionError', 'AttributeError', 'Exception', 'ImportError', 'IndexError', 'KeyError',
  'KeyboardInterrupt', 'MemoryError', 'NameError', 'NotImplementedError', 'OSError', 'RuntimeError',
  'StopIteration', 'SyntaxError', 'SystemExit', 'TypeError', 'ValueError', 'ZeroDivisionError',
  'abs', 'all', 'any', 'bin', 'bool', 'bytearray',
  'bytes', 'callable', 'chr', 'classmethod', 'compile', 'complex',
  'delattr', 'dict', 'dir', 'divmod', 'enumerate', 'eval',
  'exec', 'filter', 'float', 'frozenset', 'getattr', 'globals',
  'hasattr', 'hash', 'hex', 'id', 'input', 'int',
  'isinstance', 'issubclass', 'iter', 'len', 'list', 'locals',
  'map', 'max', 'memoryview', 'min', 'object', 'oct',
  'open', 'ord', 'pow', 'print', 'property', 'range',
  'repr', 'reversed', 'round', 'set', 'setattr', 'slice',
  'sorted', 'staticmethod', 'str', 'sum', 'super', 'tuple',
  'type', 'zip',
]);
