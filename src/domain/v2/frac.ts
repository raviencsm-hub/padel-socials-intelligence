// Exact rational numbers for the fairness ledgers (the Python reference uses fractions.Fraction).

const gcd = (a: bigint, b: bigint): bigint => {
  a = a < 0n ? -a : a;
  b = b < 0n ? -b : b;
  while (b) [a, b] = [b, a % b];
  return a;
};

export class Frac {
  readonly n: bigint;
  readonly d: bigint;
  constructor(n: bigint | number, d: bigint | number = 1n) {
    let nn = BigInt(n);
    let dd = BigInt(d);
    if (dd === 0n) throw new Error('zero denominator');
    if (dd < 0n) {
      nn = -nn;
      dd = -dd;
    }
    const g = gcd(nn, dd) || 1n;
    this.n = nn / g;
    this.d = dd / g;
  }
  static readonly ZERO = new Frac(0n);
  static of(n: number | bigint): Frac {
    return new Frac(n);
  }
  isZero(): boolean {
    return this.n === 0n;
  }
  neg(): Frac {
    return new Frac(-this.n, this.d);
  }
  div(o: Frac): Frac {
    return new Frac(this.n * o.d, this.d * o.n);
  }
  add(o: Frac): Frac {
    return new Frac(this.n * o.d + o.n * this.d, this.d * o.d);
  }
  sub(o: Frac): Frac {
    return new Frac(this.n * o.d - o.n * this.d, this.d * o.d);
  }
  mul(o: Frac): Frac {
    return new Frac(this.n * o.n, this.d * o.d);
  }
  cmp(o: Frac): number {
    const x = this.n * o.d - o.n * this.d;
    return x < 0n ? -1 : x > 0n ? 1 : 0;
  }
  eq(o: Frac): boolean {
    return this.n === o.n && this.d === o.d;
  }
  /** floor(this / width), exact, including negatives. */
  bucket(width: Frac): number {
    const num = this.n * width.d;
    const den = this.d * width.n;
    let q = num / den;
    if (num % den !== 0n && num < 0n !== den < 0n) q -= 1n;
    return Number(q);
  }
  toNumber(): number {
    return Number(this.n) / Number(this.d);
  }
  /** "n/d" in lowest terms ("n" when the denominator is 1), the form used by the parity fixtures. */
  toString(): string {
    return this.d === 1n ? `${this.n}` : `${this.n}/${this.d}`;
  }
}
