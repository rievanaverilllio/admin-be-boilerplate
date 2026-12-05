import { SetMetadata } from '@nestjs/common';

export type EndpointExposureClass = 'PUBLIC' | 'AUTHENTICATED' | 'INTERNAL' | 'ADMIN';

export const ENDPOINT_CLASS_KEY = 'endpointClass';

/**
 * Classifies endpoint exposure tier per Specification Section 9 & B5.
 */
export const EndpointClass = (exposureClass: EndpointExposureClass) =>
  SetMetadata(ENDPOINT_CLASS_KEY, exposureClass);
