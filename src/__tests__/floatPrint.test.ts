// Whole-valued floats print with decimals like Arduino; ints stay plain.
import { describe, expect, it } from 'vitest';
import { exec } from './intSemantics.test';

describe('float printing', () => {
  it('float variables, literals and float expressions print 2 decimals', () => {
    expect(exec('', 'float f=7/2; float g=3; Serial.println(f); Serial.println(g); Serial.println(2.0); Serial.println(1.5+1.5); Serial.println(g*2);')).toEqual(['3.00', '3.00', '2.00', '3.00', '6.00']);
  });
  it('digits argument is honoured', () => {
    expect(exec('', 'float g=3; Serial.println(g,0); Serial.println(g,3); Serial.print(g,1); Serial.println();')).toEqual(['3', '3.000', '3.0']);
  });
  it('casts, float arrays, float params and returns', () => {
    expect(exec('float h(float x){ return x; } float sq(int x){ return x*x; } float fa[2]={4,5};', 'int n=4; Serial.println((float)n); Serial.println(fa[1]); Serial.println(h(2)); Serial.println(sq(3));')).toEqual(['4.00', '5.00', '2.00', '9.00']);
  });
  it('integers and chars are not changed', () => {
    expect(exec('', "int i=3; Serial.println(i); Serial.println(i*2); Serial.println(7/2); char c='A'; Serial.println(c); Serial.println(i/2.0);")).toEqual(['3', '6', '3', 'A', '1.50']);
  });
});
