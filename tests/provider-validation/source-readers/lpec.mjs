import { readWordPressList } from './heating-common.mjs';

export function readCurrentSample(context) {
    return readWordPressList(context, { defaultLocality: 'Lublin' });
}
