import { describe, expect, it } from 'vitest';
import { detectLanguage, isHandoffRequest } from '@/lib/chatIntents';

describe('isHandoffRequest', () => {
  it('detects clear requests for a person, in English and French', () => {
    expect(isHandoffRequest('Can I talk to a human please?')).toBe(true);
    expect(isHandoffRequest('I want a real person')).toBe(true);
    expect(isHandoffRequest('Je voudrais parler à quelqu’un')).toBe(true);
    expect(isHandoffRequest('Je veux une vraie personne')).toBe(true);
  });

  it('ignores ordinary questions, including the French verb "conseiller"', () => {
    expect(isHandoffRequest('How much does the Growth package cost?')).toBe(false);
    expect(isHandoffRequest('Pouvez-vous me conseiller un forfait ?')).toBe(false);
  });
});

describe('detectLanguage', () => {
  it('switches on a clear signal and keeps the current language on short replies', () => {
    expect(detectLanguage('Bonjour, combien coûte votre forfait ?', 'en')).toBe('fr');
    expect(detectLanguage('How much does the package cost?', 'fr')).toBe('en');
    expect(detectLanguage('jane@example.com', 'fr')).toBe('fr');
    expect(detectLanguage('ok', 'en')).toBe('en');
  });
});
