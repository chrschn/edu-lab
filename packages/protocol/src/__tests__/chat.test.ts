import { describe, expect, it } from 'vitest';
import { containsPersonalData, redactPersonalData } from '../chat.js';

describe('personal data', () => {
  it.each([
    'my mail is anna.schmidt@example.org',
    'call me at 0171 2345678',
    'ruf +49 30 1234567 an',
    'ich wohne in der Lindenstraße 12',
    'I live at Baker Street 221',
  ])('is found in "%s"', (text) => {
    expect(containsPersonalData(text)).toBe(true);
  });

  it.each([
    'how do I make the LED glow?',
    'warum dreht sich der Roboter 90 Grad?',
    'repeat 4 times with 30 % power',
    'drive 20 cm, then turn 180',
  ])('is not found in "%s"', (text) => {
    expect(containsPersonalData(text)).toBe(false);
  });
});

describe('redacting personal data', () => {
  it('replaces every match and keeps the rest', () => {
    expect(redactPersonalData('mail a@b.de or c@d.de, then drive')).toBe(
      'mail […] or […], then drive',
    );
  });
});
