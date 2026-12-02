import { createPortabilityHandler as baseHandler } from '@runeditrun/rer/modules/portability'
export const createPortabilityHandler: typeof baseHandler
export function downloadOneShotBackup(
  exporter: import('@runeditrun/rer/modules/portability').Portability['exports'],
  actor: string,
): Promise<ReadableStream<Uint8Array>>
