import { renderExpiryMail } from './mail.service';

describe('renderExpiryMail', () => {
  const base = { title: 'Umowa A', counterparty: 'ACME', endDate: '2026-07-01', daysLeft: 7, responsiblePerson: 'Jan' };

  it('renders subject, html and text with dynamic data', () => {
    const m = renderExpiryMail(base);
    expect(m.subject).toContain('Umowa A');
    expect(m.subject).toContain('za 7 dni');
    expect(m.html).toContain('ACME');
    expect(m.html).toContain('2026-07-01');
    expect(m.text).toContain('Jan');
  });

  it('escapes HTML in user supplied fields', () => {
    const m = renderExpiryMail({ ...base, title: '<script>alert(1)</script>', counterparty: 'A & B' });
    expect(m.html).not.toContain('<script>');
    expect(m.html).toContain('&lt;script&gt;');
    expect(m.html).toContain('A &amp; B');
  });

  it('uses natural wording for today and tomorrow', () => {
    expect(renderExpiryMail({ ...base, daysLeft: 0 }).subject).toContain('dzisiaj');
    expect(renderExpiryMail({ ...base, daysLeft: 1 }).subject).toContain('jutro');
  });
});
