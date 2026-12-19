import { describe, test, expect } from 'vitest';
import { unwrap, apiErrorMessage } from '../../../utils/api';

describe('api helpers', () => {
  test('unwrap reads wrapped and raw payloads', () => {
    expect(unwrap({ data: { success: true, data: { project: { _id: '1' } } } })).toEqual({ project: { _id: '1' } });
    expect(unwrap({ data: { projects: [1] } })).toEqual({ projects: [1] });
    expect(unwrap({ data: [1, 2] })).toEqual([1, 2]);
    expect(unwrap(undefined)).toBeUndefined();
  });

  test('apiErrorMessage prefers specific messages and joins validator details', () => {
    expect(apiErrorMessage({ response: { data: { message: 'Email already registered' } } })).toBe('Email already registered');
    expect(apiErrorMessage({ response: { data: { message: 'Validation failed', details: [{ msg: 'Bad email' }, { msg: 'Short password' }] } } })).toBe('Bad email Short password');
    expect(apiErrorMessage({ response: { data: { error: 'Nope' } } })).toBe('Nope');
    expect(apiErrorMessage({}, 'fallback')).toBe('fallback');
  });
});
