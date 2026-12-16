import { getRouteManifestImage, parseRouteManifest } from '@santi020k/og'

import rawManifest from '../public/og/manifest.json'

const manifest = parseRouteManifest(rawManifest)

export const socialImage = (pathname: string) => getRouteManifestImage(manifest, pathname)
