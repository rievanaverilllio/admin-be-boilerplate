import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/**
 * Marks a route as explicitly public (Specification Section 7.1 & B5).
 * Default-deny applies to every route lacking @Public().
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
