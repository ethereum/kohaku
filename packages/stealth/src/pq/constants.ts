/** ERC-5564 schemeId registered by ERC-8441: hybrid ML-KEM-768 + secp256k1. */
export const SCHEME_ID = 3;

/** Canonical CREATE2 singletons, same address on every chain where they are deployed. */
export const ANNOUNCER = '0x55649E01B5Df198D18D95b5cc5051630cfD45564';
export const REGISTRY = '0x6538E6bf4B0eBd30A8Ea093027Ac2422ce5d6538';

export const DS_COMBINER = 'pq-stealth/hybrid-payment/v1';
export const DS_OFFSET = 'pq-stealth/offset/v1';
export const DS_VIEW_TAG = 'pq-stealth/view-tag/v1';

export const SCALAR_LENGTH = 32;
export const POINT_LENGTH = 33;
export const EK_LENGTH = 1184;
export const CT_LENGTH = 1088;
export const KEM_SEED_LENGTH = 64;
export const SHARED_SECRET_LENGTH = 32;
/** `spending_pk(33) || viewing_pk_ec(33) || ek(1184)` */
export const META_ADDRESS_LENGTH = 1250;
/** `epk(33) || ct(1088)` */
export const EPHEMERAL_PUBKEY_LENGTH = 1121;
/** `spending_seed(32) || viewing_ec_seed(32) || d(32) || z(32)` */
export const KEYGEN_SEED_LENGTH = 128;
/** `viewing_ec(32) || d(32) || z(32)` */
export const TRACKING_KEY_LENGTH = 96;
