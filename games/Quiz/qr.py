"""
Zero-dependency ISO/IEC 18004 QR Code SVG Generator (Byte mode, ECC Level M, Versions 1-6).
Supports URLs up to 106 UTF-8 bytes (ideal for join links like https://domain/quiz/?join=KANT).
"""

from typing import List, Tuple

# (version, total_data_codewords, ec_codewords_per_block, num_blocks, alignment_centers)
_VERSION_SPECS = [
    (1, 16, 10, 1, []),
    (2, 28, 16, 1, [6, 18]),
    (3, 44, 26, 1, [6, 22]),
    (4, 64, 18, 2, [6, 26]),
    (5, 86, 24, 2, [6, 30]),
    (6, 108, 16, 4, [6, 34]),
]

# GF(256) with primitive polynomial 0x11D
_EXP = [0] * 512
_LOG = [0] * 256
_x = 1
for _i in range(255):
    _EXP[_i] = _x
    _LOG[_x] = _i
    _x <<= 1
    if _x & 0x100:
        _x ^= 0x11D
for _i in range(255, 512):
    _EXP[_i] = _EXP[_i - 255]


def _gf_mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _EXP[_LOG[a] + _LOG[b]]


def _rs_generator(degree: int) -> List[int]:
    poly = [1]
    for i in range(degree):
        root = _EXP[i]
        nxt = [0] * (len(poly) + 1)
        for j, c in enumerate(poly):
            nxt[j] ^= c
            nxt[j + 1] ^= _gf_mul(c, root)
        poly = nxt
    return poly


def _rs_remainder(data: List[int], ec_len: int) -> List[int]:
    gen = _rs_generator(ec_len)
    rem = [0] * ec_len
    for b in data:
        factor = b ^ rem[0]
        rem = rem[1:] + [0]
        if factor != 0:
            for i in range(ec_len):
                rem[i] ^= _gf_mul(gen[i + 1], factor)
    return rem


def _encode_data(text: str) -> Tuple[int, List[int], List[int]]:
    raw = text.encode("utf-8")
    # Choose smallest version 1-6 that fits 4-bit mode + 8-bit length + raw bytes
    spec = None
    for s in _VERSION_SPECS:
        if len(raw) + 2 <= s[1]:
            spec = s
            break
    if spec is None:
        raise ValueError("URL too long for QR Version 1-6")

    ver, total_data_cw, ec_per_block, num_blocks, align = spec

    bits: List[int] = []

    def push(val: int, length: int) -> None:
        for i in range(length - 1, -1, -1):
            bits.append((val >> i) & 1)

    # Mode indicator: Byte (0100)
    push(0b0100, 4)
    # Character count (8 bits for versions 1-9)
    push(len(raw), 8)
    for b in raw:
        push(b, 8)

    # Terminator (up to 4 zero bits)
    cap_bits = total_data_cw * 8
    push(0, min(4, cap_bits - len(bits)))
    # Pad to byte boundary
    while len(bits) % 8 != 0:
        bits.append(0)

    # Convert to bytes & add pad codewords 0xEC, 0x11
    data_cw = []
    for i in range(0, len(bits), 8):
        byte = 0
        for b in bits[i:i + 8]:
            byte = (byte << 1) | b
        data_cw.append(byte)

    pad_bytes = [0xEC, 0x11]
    idx = 0
    while len(data_cw) < total_data_cw:
        data_cw.append(pad_bytes[idx % 2])
        idx += 1

    # Split into blocks and compute RS error correction
    block_size = total_data_cw // num_blocks
    data_blocks = [data_cw[i * block_size:(i + 1) * block_size] for i in range(num_blocks)]
    ec_blocks = [_rs_remainder(blk, ec_per_block) for blk in data_blocks]

    # Interleave data codewords, then EC codewords
    codewords: List[int] = []
    for i in range(block_size):
        for blk in data_blocks:
            codewords.append(blk[i])
    for i in range(ec_per_block):
        for ec in ec_blocks:
            codewords.append(ec[i])

    return ver, codewords, align


def _format_bits(mask: int) -> int:
    # ECC Level M = 00 -> 5-bit data = (00 << 3) | mask
    data = (0b00 << 3) | mask
    rem = data << 10
    poly = 0b10100110111
    for i in range(14, 9, -1):
        if (rem >> i) & 1:
            rem ^= poly << (i - 10)
    return ((data << 10) | rem) ^ 0b101010000010010


def _mask_fn(mask: int, r: int, c: int) -> bool:
    if mask == 0:
        return (r + c) % 2 == 0
    if mask == 1:
        return r % 2 == 0
    if mask == 2:
        return c % 3 == 0
    if mask == 3:
        return (r + c) % 3 == 0
    if mask == 4:
        return (r // 2 + c // 3) % 2 == 0
    if mask == 5:
        return ((r * c) % 2 + (r * c) % 3) == 0
    if mask == 6:
        return (((r * c) % 2 + (r * c) % 3) % 2) == 0
    return (((r + c) % 2 + (r * c) % 3) % 2) == 0


def _penalty(mat: List[List[int]]) -> int:
    n = len(mat)
    score = 0
    # Rule 1: 5+ same color in row/col
    for r in range(n):
        run = 1
        for c in range(1, n):
            if mat[r][c] == mat[r][c - 1]:
                run += 1
                if run == 5:
                    score += 3
                elif run > 5:
                    score += 1
            else:
                run = 1
    for c in range(n):
        run = 1
        for r in range(1, n):
            if mat[r][c] == mat[r - 1][c]:
                run += 1
                if run == 5:
                    score += 3
                elif run > 5:
                    score += 1
            else:
                run = 1
    # Rule 2: 2x2 blocks
    for r in range(n - 1):
        for c in range(n - 1):
            v = mat[r][c]
            if v == mat[r][c + 1] == mat[r + 1][c] == mat[r + 1][c + 1]:
                score += 3
    # Rule 4: dark ratio balance
    dark = sum(sum(row) for row in mat)
    pct = (dark * 100) // (n * n)
    score += (abs(pct - 50) // 5) * 10
    return score


def generate_qr_matrix(text: str) -> List[List[int]]:
    ver, codewords, align = _encode_data(text)
    size = 17 + 4 * ver
    mat = [[0] * size for _ in range(size)]
    reserved = [[False] * size for _ in range(size)]

    def set_func(r: int, c: int, val: int) -> None:
        if 0 <= r < size and 0 <= c < size:
            mat[r][c] = val
            reserved[r][c] = True

    # Finder patterns + separators
    for (fr, fc) in [(0, 0), (0, size - 7), (size - 7, 0)]:
        for dr in range(-1, 8):
            for dc in range(-1, 8):
                rr, cc = fr + dr, fc + dc
                if 0 <= rr < size and 0 <= cc < size:
                    in_outer = 0 <= dr <= 6 and 0 <= dc <= 6
                    on_border = dr in (0, 6) or dc in (0, 6)
                    in_inner = 2 <= dr <= 4 and 2 <= dc <= 4
                    set_func(rr, cc, 1 if (in_outer and (on_border or in_inner)) else 0)

    # Alignment patterns
    for ar in align:
        for ac in align:
            if reserved[ar][ac]:
                continue
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    val = 1 if (max(abs(dr), abs(dc)) in (0, 2)) else 0
                    set_func(ar + dr, ac + dc, val)

    # Timing patterns
    for i in range(8, size - 8):
        if not reserved[6][i]:
            set_func(6, i, 1 if i % 2 == 0 else 0)
        if not reserved[i][6]:
            set_func(i, 6, 1 if i % 2 == 0 else 0)

    # Dark module
    set_func(4 * ver + 9, 8, 1)

    # Reserve format info strips
    for i in range(9):
        reserved[8][i] = True
        reserved[i][8] = True
    for i in range(8):
        reserved[8][size - 1 - i] = True
        reserved[size - 1 - i][8] = True

    # Place data bits in upward/downward 2-column zigzag
    data_bits = []
    for cw in codewords:
        for i in range(7, -1, -1):
            data_bits.append((cw >> i) & 1)

    bit_idx = 0
    col = size - 1
    upward = True
    while col > 0:
        if col == 6:
            col -= 1
        rows = range(size - 1, -1, -1) if upward else range(size)
        for r in rows:
            for dc in (0, -1):
                c = col + dc
                if not reserved[r][c]:
                    mat[r][c] = data_bits[bit_idx] if bit_idx < len(data_bits) else 0
                    bit_idx += 1
        upward = not upward
        col -= 2

    # Try all 8 masks and pick lowest penalty
    best_mat = None
    best_score = 10**9
    for mask in range(8):
        cand = [row[:] for row in mat]
        for r in range(size):
            for c in range(size):
                if not reserved[r][c] and _mask_fn(mask, r, c):
                    cand[r][c] ^= 1

        fb = _format_bits(mask)
        # Write format bits around top-left and split bottom-left / top-right
        for i in range(6):
            bit = (fb >> i) & 1
            cand[i][8] = bit
        cand[7][8] = (fb >> 6) & 1
        cand[8][8] = (fb >> 7) & 1
        cand[8][7] = (fb >> 8) & 1
        for i in range(9, 15):
            cand[8][14 - i] = (fb >> i) & 1

        for i in range(8):
            cand[8][size - 1 - i] = (fb >> i) & 1
        for i in range(8, 15):
            cand[size - 15 + i][8] = (fb >> i) & 1

        sc = _penalty(cand)
        if sc < best_score:
            best_score = sc
            best_mat = cand

    return best_mat or mat


def generate_qr_svg(text: str, module_size: int = 6, quiet: int = 3) -> str:
    mat = generate_qr_matrix(text)
    n = len(mat)
    total = (n + 2 * quiet) * module_size
    rects = []
    for r in range(n):
        for c in range(n):
            if mat[r][c]:
                x = (c + quiet) * module_size
                y = (r + quiet) * module_size
                rects.append(f'<rect x="{x}" y="{y}" width="{module_size}" height="{module_size}"/>')
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total} {total}" '
        f'shape-rendering="crispEdges" role="img" aria-label="QR-kode for å bli med i quizen">'
        f'<rect width="100%" height="100%" fill="#ffffff" rx="12"/>'
        f'<g fill="#0f172a">{"".join(rects)}</g>'
        f'</svg>'
    )

