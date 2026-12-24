// @ts-check
import { join } from 'node:path';

/**
 * Packaging. See ADR 0014 and docs/architecture.md §5.
 *
 * `pnpm package` builds the current platform's installer in
 * apps/desktop/release/: an AppImage on Linux, an NSIS installer on Windows,
 * a universal dmg on macOS (8.6a). The app needs no
 * node_modules at run time — the main process imports only Electron and Node,
 * and Vite bundles everything else into out/ — so `files` is out/ alone and
 * every dependency is a devDependency.
 *
 * Fuses are Electron features compiled into the binary and switched off here,
 * where no JavaScript can switch them back on. They close the ways a shipped
 * Electron app is commonly turned into a general-purpose Node runtime.
 * `enableEmbeddedAsarIntegrityValidation` makes Windows and macOS refuse an
 * app.asar that has been altered since packaging; Electron does not implement
 * it on Linux.
 *
 * One fuse differs in the build the packaged smoke test drives:
 * `LEATHERCAD_PACKAGE_FOR_E2E=1` leaves the inspector arguments on, because
 * Playwright attaches to Electron through them. Everything else — asar, paths,
 * resources, the other fuses — is the shipped configuration.
 *
 * @type {import('electron-builder').Configuration}
 */

/** The .lcp type, as `LCP_MIME` in packages/persist writes it into every file. */
const LCP_MIME = 'application/vnd.leathercad.project';

/** One line on what the app is: the Linux entry's comment, and Windows' description. */
const SYNOPSIS = 'Leathercraft patterns that print at exact 1:1 scale';

/**
 * The .lcp type's icon on Linux (R14). Named for the app id, not the type
 * (application-vnd.leathercad.project): a Flatpak exports only icons that
 * start with its id, and the type's `<icon>` says which one it is.
 */
const DOCUMENT_ICON = 'io.github.crnlsp.leathercad.project';

/**
 * The document icon's files and the type's definition, as [source, destination]
 * pairs for a Linux package: the hicolor icons and shared-mime-info's file.
 * @param {string} share the package's `share` directory, which differs in a
 *   Flatpak from a .deb
 * @param {string} mimeName the type definition's file name in it
 * @returns {[string, string][]}
 */
function documentFiles(share, mimeName) {
  const build = join(import.meta.dirname, 'build');
  return [
    [join(build, 'linux/io.github.crnlsp.leathercad.xml'), `${share}/mime/packages/${mimeName}`],
    ...[16, 32, 48, 64, 128, 256, 512].map((size) => [
      join(build, `document/${size}x${size}.png`),
      `${share}/icons/hicolor/${size}x${size}/mimetypes/${DOCUMENT_ICON}.png`,
    ]),
  ];
}

export default {
  appId: 'io.github.crnlsp.leathercad',
  productName: 'LeatherCAD',
  executableName: 'leathercad',
  copyright: 'Copyright © 2026 crnlsp',
  // package.json's description is for developers ("Electron shell for …"); the
  // NSIS installer writes it as its own file description, the shortcuts' tooltip
  // and the uninstall entry's comment, so the packaged one is the synopsis.
  extraMetadata: { description: SYNOPSIS },
  directories: { output: 'release', buildResources: 'build' },
  files: ['out/**/*', 'package.json'],
  asar: true,
  // No native modules to rebuild: nothing in node_modules ships. See above.
  npmRebuild: false,
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: process.env['LEATHERCAD_PACKAGE_FOR_E2E'] === '1',
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
    loadBrowserProcessSpecificV8Snapshot: false,
    // R6: the renderer and its assets now load from app://leathercad, so
    // file:// pages need none of Electron's extra privileges (ADR 0014).
    grantFileProtocolExtraPrivileges: false,
  },
  // The licences, beside app.asar in every install (8.6b): LeatherCAD's own,
  // and the third-party notices the build wrote from what it bundled. The app
  // shows the notices from Help, from inside the archive.
  extraResources: [
    { from: '../../LICENSE', to: 'LICENSE.txt' },
    { from: 'out/renderer/THIRD_PARTY_NOTICES.txt', to: 'THIRD_PARTY_NOTICES.txt' },
  ],
  artifactName: '${productName}-${version}-${arch}.${ext}',
  // Double-click a .lcp to open it (slice 8.5): the NSIS installer registers
  // it for this user, the dmg's Info.plist declares it, and on Linux it is the
  // desktop entry's MimeType plus the shared-mime-info file below.
  fileAssociations: [
    {
      ext: 'lcp',
      name: 'LeatherCAD project',
      description: 'LeatherCAD project',
      role: 'Editor',
      // build/lcp.ico and build/lcp.icns, drawn from build/document.svg (R14);
      // the name has no extension, so each platform takes its own.
      icon: 'lcp',
    },
  ],
  // The icon is drawn once, in build/icon.svg, and rendered to each format by
  // `pnpm icons:generate` (slice 8.5a); the files are committed.
  linux: {
    target: ['AppImage', 'deb'],
    icon: 'build/icons',
    category: 'Graphics',
    synopsis: SYNOPSIS,
    // The desktop entry's MimeType. Not `mimeType` on the file association,
    // which also makes electron-builder write a definition of the type of its
    // own, with a generic document's icon, that wins over ours: where the
    // definition and the icon come from is build/linux/*.xml and documentFiles.
    mimeTypes: [LCP_MIME],
    description:
      'Design leathercraft patterns — parts, stitch lines, holes — that print at exact 1:1 scale.',
    // The desktop entry is named for `desktopName` in package.json, which is
    // also the window's app_id / WM_CLASS: without the match, a desktop cannot
    // tell which entry a running window belongs to, and shows a generic icon.
    syncDesktopName: true,
    // AppStream metadata, for app catalogs (build/linux/*.appdata.xml says
    // why). The app's own directory is the AppImage's root, so this lands in
    // its usr/share/metainfo/. electron-builder has no per-target extraFiles:
    // the .deb gets a copy under /opt/LeatherCAD/ that nothing reads.
    extraFiles: [
      {
        from: 'build/linux/io.github.crnlsp.leathercad.appdata.xml',
        to: 'usr/share/metainfo/io.github.crnlsp.leathercad.appdata.xml',
      },
    ],
    desktop: {
      entry: {
        GenericName: 'Leathercraft pattern designer',
        Keywords: 'leather;leathercraft;pattern;stitch;sewing;template;print;',
      },
    },
  },
  // The .deb (B4), for Ubuntu and Debian: it installs like any program and
  // needs no FUSE. Lower case, because dpkg refuses a capital in a package name.
  //
  // electron-builder's own after-install script handles the sandbox, so none
  // is switched off here: it makes chrome-sandbox setuid root where the kernel
  // has no user namespaces, and on Ubuntu 24.04 and later, where AppArmor
  // refuses them to an unconfined program, it installs a profile that grants
  // them to /opt/LeatherCAD/leathercad alone. Its default dependencies are
  // kept, plus the two Electron links against that a clean Ubuntu does not
  // bring: ALSA (`libasound2t64` is the 24.04 name of `libasound2`) and
  // `libgbm1`, which 24.04 happens to pull in and 22.04 does not.
  deb: {
    packageName: 'leathercad',
    maintainer: 'crnlsp <96597273+crnlsp@users.noreply.github.com>',
    depends: [
      'libgtk-3-0',
      'libnotify4',
      'libnss3',
      'libxss1',
      'libxtst6',
      'xdg-utils',
      'libatspi2.0-0',
      'libuuid1',
      'libsecret-1-0',
      'libasound2t64 | libasound2',
      'libgbm1',
    ],
    // Print runs `lp` and `lpstat`, and does without them (printing.ts). The
    // default recommendation is a tray library, which the app has no use for.
    recommends: ['cups-client'],
    // The type's definition and its icons (see `mimeTypes` under linux).
    fpm: documentFiles('/usr/share', 'io.github.crnlsp.leathercad.xml').map(
      ([source, destination]) => `${source}=${destination}`,
    ),
  },
  // The Flatpak (slice 8.5), built by `pnpm package:flatpak` — separately from
  // `pnpm package`, because it needs flatpak-builder and the Flathub runtimes.
  // Electron's own base app, on the current Freedesktop runtime.
  flatpak: {
    runtime: 'org.freedesktop.Platform',
    runtimeVersion: '24.08',
    sdk: 'org.freedesktop.Sdk',
    base: 'org.electronjs.Electron2.BaseApp',
    baseVersion: '24.08',
    // What the sandbox lets it reach. The display — Wayland and X11 both, as
    // Electron picks between them at start-up — and the GPU for drawing;
    // the home directory, because a pattern is saved wherever the maker keeps
    // it and Open Recent reopens it from there after a restart, which a
    // portal's per-session grant cannot; nothing else. No network — the one
    // request the app makes, its update check, is not the Flatpak's to make:
    // Flathub updates it (ADR 0020) — and no audio.
    finishArgs: [
      '--socket=wayland',
      '--socket=x11',
      '--share=ipc',
      '--device=dri',
      '--filesystem=home',
    ],
    // The .lcp type, where a Flatpak exports shared-mime-info from, and its icons.
    files: documentFiles('/share', 'io.github.crnlsp.leathercad.xml'),
  },
  // Windows (8.6a): an NSIS installer. Unsigned, by decision (roadmap 8.6,
  // Code signing); electron-builder would sign if CSC_LINK were ever set, with
  // no change here.
  win: { target: ['nsis'], icon: 'build/icon.ico' },
  // Assisted (R12; the installer spec §3): it asks for whom — only for me by
  // default, no administrator; everyone with one — and where, then offers to
  // start the app. build/installer.nsh guards both: one install per account,
  // and no folder that holds anything but LeatherCAD, since an uninstall
  // removes the whole folder. It never removes the maker's data (§2).
  nsis: {
    oneClick: false,
    perMachine: false,
    allowElevation: true,
    allowToChangeInstallationDirectory: true,
    runAfterFinish: true,
    deleteAppDataOnUninstall: false,
    // The app's languages (SUPPORTED_LANGUAGES), which installer.nsh's own
    // words are written in; any other system language gets English.
    installerLanguages: ['en_US', 'pl_PL', 'de_DE', 'ru_RU', 'fr_FR', 'es_ES', 'pt_BR'],
  },
  // The Microsoft Store's package (B5, ADR 0024), built by `pnpm package:msix`
  // apart from `pnpm package`: electron-builder's `appx` target, written as
  // .msix. It is never attached to a release; the maintainer uploads it to
  // Partner Center, and the Store signs it. build/AppxManifest.xml leaves
  // %APPDATA%\leathercad unvirtualized, so templates and settings survive
  // reinstalling and are the .exe's too; that needs `unvirtualizedResources`.
  // The .lcp association comes from `fileAssociations` above.
  appx: {
    artifactName: '${productName}-${version}-${arch}.msix',
    customManifestPath: 'AppxManifest.xml',
    capabilities: ['runFullTrust', 'unvirtualizedResources'],
    // Partner Center's identity for the reserved name replaces these three
    // (docs/store-listing.md). Until then they name a package CI signs with a
    // throwaway certificate whose subject is this publisher.
    identityName: 'crnlsp.LeatherCAD',
    publisher: 'CN=crnlsp',
    publisherDisplayName: 'crnlsp',
    applicationId: 'LeatherCAD',
    displayName: 'LeatherCAD',
    backgroundColor: 'transparent',
    languages: ['en-US', 'pl-PL', 'de-DE', 'ru-RU', 'fr-FR', 'es-ES', 'pt-BR'],
    // Windows 10 1903, the first to read desktop6's switch; the latest tested
    // is Windows 11 24H2, so Windows 11 reads the folder exclusion.
    minVersion: '10.0.18362.0',
    maxVersionTested: '10.0.26100.0',
  },
  // macOS (8.6a): one dmg for Apple silicon and Intel. Flipping the fuses
  // rewrites the binary and invalidates Electron's own signature, and an
  // arm64 app with no valid signature will not start at all — so, with no
  // Developer ID (roadmap 8.6, Code signing), it is signed ad hoc ('-'). Were
  // CSC_LINK ever set, electron-builder would find a real identity instead.
  mac: {
    target: [{ target: 'dmg', arch: ['universal'] }],
    icon: 'build/icon.icns',
    category: 'public.app-category.graphics-design',
    identity: process.env['CSC_LINK'] === undefined ? '-' : undefined,
  },
  // Releases are uploaded by .github/workflows/release.yml, not by the builder.
  publish: null,
};
