import { describe, expect, it } from 'vitest';
import { decryptField, encryptField, newItemKey, openSealed, sealTo, sodium } from './vaultCrypto';

const UID = '7d0c6c1e-9a0b-4d7e-8f3c-0b1a2c3d4e5f';

describe('login secrets (Design section 10)', () => {
  it('encrypts a field, seals the item key to two people, and each opens it', async () => {
    const s = await sodium();
    const ann = s.crypto_box_keypair();
    const bob = s.crypto_box_keypair();
    const item = await newItemKey();
    const { nonce, ct } = await encryptField(item, UID, 'pw', 1, 'S3cret pass ✓');
    for (const kp of [ann, bob]) {
      const opened = await openSealed(await sealTo(item, kp.publicKey), kp.privateKey);
      expect(await decryptField(opened, UID, 'pw', 1, nonce, ct)).toBe('S3cret pass ✓');
    }
  });

  it("refuses text moved to another login, field or key version", async () => {
    const item = await newItemKey();
    const { nonce, ct } = await encryptField(item, UID, 'pw', 1, 'x');
    await expect(decryptField(item, UID.replace('7', '8'), 'pw', 1, nonce, ct)).rejects.toThrow();
    await expect(decryptField(item, UID, 'codes', 1, nonce, ct)).rejects.toThrow();
    await expect(decryptField(item, UID, 'pw', 2, nonce, ct)).rejects.toThrow();
  });

  it('a copy sealed to someone else does not open, and a sealed copy is 80 bytes', async () => {
    const s = await sodium();
    const ann = s.crypto_box_keypair();
    const eve = s.crypto_box_keypair();
    const sealed = await sealTo(await newItemKey(), ann.publicKey);
    expect(sealed.length).toBe(80); // the server checks this size
    await expect(openSealed(sealed, eve.privateKey)).rejects.toThrow();
  });
});
