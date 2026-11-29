import { readWaterSample } from './water-common.mjs';

export const readerConfig =     {
        "providerId": "mpwik_wroclaw",
        "locality": "Wrocław",
        "format": "json",
        "requestInit": {
            "method": "POST",
            "headers": {
                "content-type": "application/x-www-form-urlencoded; charset=UTF-8",
                "accept": "application/json",
                "x-requested-with": "XMLHttpRequest",
                "origin": "https://www.mpwik.wroc.pl",
                "referer": "https://www.mpwik.wroc.pl/"
            },
            "body": "action=all"
        }
    };

export async function readCurrentSample(context) {
    return readWaterSample(context, readerConfig);
}

