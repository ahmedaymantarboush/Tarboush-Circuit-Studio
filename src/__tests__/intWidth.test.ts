// Integer width and bool semantics: values wrap or collapse like the C type.
import { describe, expect, it } from 'vitest';
import { exec } from './intSemantics.test';

describe('integer width', () => {
  it('uint8_t / byte wrap at 256', () => {
    expect(exec('', 'uint8_t u=250; u=u+10; Serial.println(u); byte q=255; q++; Serial.println(q); uint8_t z=250; z+=10; Serial.println(z); uint8_t d=0; d--; Serial.println(d);')).toEqual(['4', '0', '4', '255']);
  });
  it('int16_t wraps signed', () => {
    expect(exec('', 'int16_t s=32767; s=s+1; Serial.println(s); int16_t t=-32768; t--; Serial.println(t);')).toEqual(['-32768', '32767']);
  });
  it('int and unsigned wrap at 32 bits on ESP32', () => {
    expect(exec('', 'int big=2147483647; big=big+1; Serial.println(big); unsigned int w=0; w=w-1; Serial.println(w); unsigned long m=4294967295; m++; Serial.println(m);')).toEqual(['-2147483648', '4294967295', '0']);
  });
  it('declarations, parameters, returns and globals wrap too', () => {
    expect(exec('uint8_t g=250; uint8_t add(uint8_t a, uint8_t b){ return a+b; } int8_t neg(int x){ return x; }', 'uint8_t v=300; Serial.println(v); Serial.println(add(200,100)); g+=10; Serial.println(g); Serial.println(neg(200));')).toEqual(['44', '44', '4', '-56']);
  });
  it('wider and untyped values are unchanged', () => {
    expect(exec('', 'long long x=5000000000LL; Serial.println(x); int i=100000; Serial.println(i*2); uint16_t h=65535; h++; Serial.println(h);')).toEqual(['5000000000', '200000', '0']);
  });
});
describe('bool', () => {
  it('any non-zero value is 1', () => {
    expect(exec('', 'bool b=5; Serial.println(b); b=7; Serial.println(b); bool c=0.5; Serial.println(c); bool z=0; Serial.println(z); bool d=-1; Serial.println(d);')).toEqual(['1', '1', '1', '0', '1']);
  });
  it('bool parameters and globals', () => {
    expect(exec('bool gb=3; bool f(bool x){ return x; }', 'Serial.println(gb); Serial.println(f(9));')).toEqual(['1', '1']);
  });
});
