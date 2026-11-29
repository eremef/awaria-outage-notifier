import { readRssList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readRssList(context, { saveCapture: true });
}
