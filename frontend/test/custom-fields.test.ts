import { describe, expect, it } from 'vitest';
import { customFieldErrors } from '../src/features/vault/CustomFieldsEditor';
import { cleanPayload, customFieldDefs } from '../src/features/vault/secretTemplates';
import { validateImport } from '../src/features/settings/transfer';

describe('custom fields', () => {
  it('are kept in the encrypted payload, trimmed and without empty rows', () => {
    const payload = cleanPayload({
      name: 'AWS',
      customFields: [
        { label: '  Account ID ', value: '1234-5678' },
        { label: '', value: '' },
        { label: 'Secret answer', value: 'blue', hidden: true },
        { label: 'Region', value: 'us-east-1', hidden: false },
      ],
    });
    expect(payload.customFields).toEqual([
      { label: 'Account ID', value: '1234-5678' },
      { label: 'Secret answer', value: 'blue', hidden: true },
      { label: 'Region', value: 'us-east-1' },
    ]);
  });

  it('drops the key entirely when every row is empty', () => {
    expect(cleanPayload({ name: 'x', customFields: [{ label: ' ', value: '' }] })).toEqual({ name: 'x' });
  });

  it('shows hidden values as secret fields', () => {
    const defs = customFieldDefs({
      name: 'x',
      customFields: [{ label: 'PIN', value: '0000', hidden: true }],
    });
    expect(defs).toEqual([
      expect.objectContaining({ key: 'custom:0', label: 'PIN', secret: true, value: '0000' }),
    ]);
  });

  it('requires a name for filled values and rejects duplicate names', () => {
    expect(
      customFieldErrors([
        { label: '', value: 'orphan' },
        { label: 'Region', value: 'a' },
        { label: 'region', value: 'b' },
        { label: '', value: '' },
      ]),
    ).toEqual({
      'custom-0': 'Give this field a name.',
      'custom-1': null,
      'custom-2': expect.stringMatching(/already used/),
      'custom-3': null,
    });
  });

  it('survive a backup import and reject malformed ones', () => {
    const [item] = validateImport([
      {
        type: 'LOGIN',
        data: { name: 'AWS', customFields: [{ label: 'Region', value: 'us-east-1', hidden: false }] },
      },
    ]);
    expect(item!.data.customFields).toEqual([{ label: 'Region', value: 'us-east-1' }]);
    expect(() =>
      validateImport([{ type: 'LOGIN', data: { name: 'AWS', customFields: [{ label: 'x', value: 1 }] } }]),
    ).toThrow('Invalid custom fields');
  });
});
