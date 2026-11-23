import { describe, it, expect } from 'vitest';
import { add, canAdd } from '../src/cart';

describe('cart', () => {
  it('adds a price to the total [R1.1]', () => {
    expect(add(2, 3)).toBe(5);
  });
  // Validates: Requirements 1.2
  it('allows a ninth item', () => {
    expect(canAdd(8)).toBe(true);
  });
  it('module loads [infra]', () => {
    expect(canAdd(10)).toBe(false);
  });
});
