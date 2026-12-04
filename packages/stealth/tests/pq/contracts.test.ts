import { describe, expect, it } from 'vitest';

import { selector } from '../../src/pq/abi.ts';
import { toHex } from '../../src/pq/bytes.ts';
import {
  ANNOUNCEMENT_TOPIC,
  decodeAnnouncementLog,
  decodeStealthMetaAddressResult,
  encodeAnnounce,
  encodeRegisterKeys,
  encodeStealthMetaAddressOf,
  erc20TransferMetadata,
  nativeTransferMetadata,
} from '../../src/pq/contracts.ts';
import { abiOracle, b, rustPayment } from './vectors.ts';

describe('calldata matches an independent encoder (viem, see tests/vectors/abi-oracle.json)', () => {
  it('selectors and the Announcement topic', () => {
    expect(toHex(selector('announce(uint256,address,bytes,bytes)'))).toBe(abiOracle.selectors.announce);
    expect(toHex(selector('registerKeys(uint256,bytes)'))).toBe(abiOracle.selectors.registerKeys);
    expect(toHex(selector('stealthMetaAddressOf(address,uint256)'))).toBe(abiOracle.selectors.stealthMetaAddressOf);
    expect(ANNOUNCEMENT_TOPIC).toBe(abiOracle.announcementTopic);
  });

  it('announce(3, address, epk || ct, metadata) for the Rust payment', () => {
    const call = {
      stealthAddress: rustPayment.stealth_address,
      ephemeralPubKey: b(rustPayment.ephemeral_pub_key),
      metadata: b(rustPayment.metadata),
    };

    expect(encodeAnnounce(call)).toBe(abiOracle.announceCalldata);
    expect(encodeAnnounce({ ...call, schemeId: 3 })).toBe(abiOracle.announceCalldata);
  });

  it('registerKeys(3, meta) and the empty clear of a schemeId 1 entry', () => {
    expect(encodeRegisterKeys(b(rustPayment.meta_address))).toBe(abiOracle.registerKeysCalldata);
    expect(encodeRegisterKeys(new Uint8Array(0), 1)).toBe(abiOracle.clearKeysCalldata);
  });

  it('refuses to register an invalid schemeId 3 meta-address', () => {
    expect(() => encodeRegisterKeys(new Uint8Array(66))).toThrow(/1250 bytes/);
  });

  it('stealthMetaAddressOf(registrant, 3) and its result', () => {
    expect(encodeStealthMetaAddressOf(abiOracle.caller)).toBe(abiOracle.stealthMetaAddressOfCalldata);
    expect(toHex(decodeStealthMetaAddressResult(abiOracle.stealthMetaAddressOfResult)!.spendingPublicKey)).toBe(rustPayment.meta_address.slice(0, 68));
    expect(decodeStealthMetaAddressResult(abiOracle.emptyResult)).toBeNull();
  });
});

describe('Announcement logs', () => {
  const log = { topics: abiOracle.logTopics, data: abiOracle.logData };

  it('decodes the log the independent encoder produced', () => {
    const decoded = decodeAnnouncementLog(log)!;

    expect(decoded.schemeId).toBe(3n);
    expect(decoded.stealthAddress).toBe(abiOracle.checksumStealthAddress);
    expect(decoded.caller.toLowerCase()).toBe(abiOracle.caller);
    expect(toHex(decoded.ephemeralPubKey)).toBe(rustPayment.ephemeral_pub_key);
    expect(toHex(decoded.metadata)).toBe(rustPayment.metadata);
  });

  it('is null for other events and for malformed logs, never a throw', () => {
    expect(decodeAnnouncementLog({ topics: ['0x' + '00'.repeat(32)], data: '0x' })).toBeNull();
    expect(decodeAnnouncementLog({ ...log, topics: log.topics.slice(0, 3) })).toBeNull();
    expect(decodeAnnouncementLog({ ...log, data: '0x' })).toBeNull();
    expect(decodeAnnouncementLog({ ...log, data: log.data.slice(0, -64) })).toBeNull();
    expect(decodeAnnouncementLog({ ...log, data: 'zz' })).toBeNull();
    expect(decodeAnnouncementLog({ ...log, topics: [log.topics[0]!, log.topics[1]!, '0x' + 'ff'.repeat(32), log.topics[3]!] })).toBeNull();
  });

  it('is null when a bytes length claims more than the data holds', () => {
    const huge = `0x${'00'.repeat(31)}40${'00'.repeat(31)}80${'ff'.repeat(32)}${'00'.repeat(32)}`;

    expect(decodeAnnouncementLog({ ...log, data: huge })).toBeNull();
  });
});

describe('ERC-5564 token metadata', () => {
  it('native: view tag, 0xeeeeeeee, 0xEeee...EEeE, amount (the V3-08a layout)', () => {
    const metadata = nativeTransferMetadata(0x02, 10n ** 18n);

    expect(toHex(metadata)).toBe(
      '0x02eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee0000000000000000000000000000000000000000000000000de0b6b3a7640000',
    );
    expect(metadata.length).toBe(57);
  });

  it('erc20: view tag, transfer selector, token, amount', () => {
    const metadata = erc20TransferMetadata(0xab, '0xdAC17F958D2ee523a2206206994597C13D831ec7', 1_000_000n);

    expect(metadata.length).toBe(57);
    expect(toHex(metadata.slice(0, 5))).toBe('0xaba9059cbb');
    expect(toHex(metadata.slice(5, 25))).toBe('0xdac17f958d2ee523a2206206994597c13d831ec7');
  });
});
