#!/usr/bin/env python3
"""Ondertekent een APK (schema v2, Android 7 en hoger): onderteken.py in.apk uit.apk sleutel.pem certificaat.pem
De sleutel hoort nooit in deze openbare map. Vereist: cryptography."""
import hashlib, struct, sys
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as S
from cryptography.hazmat.primitives.asymmetric import padding
u32 = lambda n: struct.pack('<I', n)
u64 = lambda n: struct.pack('<Q', n)
lp = lambda b: u32(len(b)) + b
MAGIE = b'APK Sig Block 42'; ALG = 0x0103  # RSA PKCS#1 v1.5 met SHA-256

def main(bron, doel, sleutel, cert):
    d = open(bron, 'rb').read()
    key = S.load_pem_private_key(open(sleutel, 'rb').read(), None)
    c = x509.load_pem_x509_certificate(open(cert, 'rb').read())
    e = d.rfind(b'PK\x05\x06'); cd = struct.unpack('<I', d[e + 16:e + 20])[0]
    inhoud, index, slot = d[:cd], d[cd:e], d[e:]
    if inhoud[-16:] == MAGIE: inhoud = inhoud[:-(struct.unpack('<Q', inhoud[-24:-16])[0] + 8)]
    p = len(inhoud); slot0 = slot[:16] + u32(p) + slot[20:]
    st = [x[i:i + 2 ** 20] for x in (inhoud, index, slot0) for i in range(0, len(x), 2 ** 20)]
    dig = hashlib.sha256(b'\x5a' + u32(len(st)) + b''.join(hashlib.sha256(b'\xa5' + u32(len(s)) + s).digest() for s in st)).digest()
    data = lp(lp(u32(ALG) + lp(dig))) + lp(lp(c.public_bytes(S.Encoding.DER))) + lp(b'')
    sig = key.sign(data, padding.PKCS1v15(), hashes.SHA256())
    pub = key.public_key().public_bytes(S.Encoding.DER, S.PublicFormat.SubjectPublicKeyInfo)
    v2 = lp(lp(lp(data) + lp(lp(u32(ALG) + lp(sig))) + lp(pub)))
    paar = u64(len(v2) + 4) + u32(0x7109871a) + v2
    n = u64(len(paar) + 24); blok = n + paar + n + MAGIE
    open(doel, 'wb').write(inhoud + blok + index + slot[:16] + u32(p + len(blok)) + slot[20:])

if __name__ == '__main__': main(*sys.argv[1:5])
