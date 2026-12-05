import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';

/**
 * Pre-computed Argon2id dummy hash (m=65536, t=3, p=1) used when a login email does not exist,
 * keeping verification latency uniform to mitigate user-enumeration timing attacks (Section 6.2).
 */
const DUMMY_ARGON2ID_HASH =
  '$argon2id$v=19$m=65536,t=3,p=1$c29tZXNhbHQxMjM0NTY3OA$RdescudvJCsgt3ub+b+dWRWJTmaaJObG';

/**
 * Argon2id password hashing service (Specification Section 6.2).
 */
@Injectable()
export class PasswordService {
  private readonly options = {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MiB
    timeCost: 3,
    parallelism: 1,
    raw: false as const,
  } satisfies argon2.HashOptions & { raw: false };

  async hash(plainPassword: string): Promise<string> {
    return argon2.hash(plainPassword, this.options);
  }

  async verify(passwordHash: string, plainPassword: string): Promise<boolean> {
    try {
      return await argon2.verify(passwordHash, plainPassword);
    } catch {
      return false;
    }
  }

  /**
   * Executes a dummy Argon2id verification to equalize response timing on unknown emails.
   */
  async verifyDummy(plainPassword: string): Promise<void> {
    try {
      await argon2.verify(DUMMY_ARGON2ID_HASH, plainPassword);
    } catch {
      // Ignore dummy verification errors intentionally
    }
  }
}
