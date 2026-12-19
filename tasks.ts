/*!
 * Builds the React projects of the adapter with vite:
 * - src-admin: the admin UI, copied to admin/
 * - src-widgets: the vis-2 widgets, copied to widgets/luna/
 * "tsx tasks.ts --react" builds the admin UI,
 * "tsx tasks.ts --widgets" builds the vis-2 widgets,
 * "tsx tasks.ts" builds both, see the scripts in package.json
 */
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { buildReact, copyFiles, deleteFoldersRecursive, npmInstall, patchHtmlFile } from '@iobroker/build-tools';

const { name } = JSON.parse(readFileSync(`${__dirname}/package.json`, 'utf8')) as { name: string };

/** Name of the adapter without the "iobroker." prefix */
const adapterName = name.replace('iobroker.', '');

/**
 * Installs the dependencies of a React project, if they are missing
 *
 * @param src The folder of the React project
 */
async function installDependencies(src: string): Promise<void> {
    if (!existsSync(`${src}node_modules`)) {
        await npmInstall(src);
    }
}

/** Folder of the admin UI, relative to this file */
const adminSrcDir = 'src-admin/';

/** The pages of the admin UI, which are built into the admin directory */
const adminPages = ['index_m.html'];

/** Builds the admin UI and copies it to admin/ */
async function buildAdmin(): Promise<void> {
    const src = `${__dirname}/${adminSrcDir}`;

    deleteFoldersRecursive(`${src}build`);
    // Delete the files of the previous build. The other files in admin/ (e.g. the icon) are kept
    for (const file of ['assets', ...adminPages]) {
        rmSync(`${__dirname}/admin/${file}`, { recursive: true, force: true });
    }

    await installDependencies(src);
    // tsc checks the types first, then vite builds the bundle
    await buildReact(src, { rootDir: __dirname, vite: true, tsc: true });
    copyFiles([`${adminSrcDir}build/**/*`], 'admin');

    // In the admin, socket.io is loaded directly from the admin instance
    for (const page of adminPages) {
        await patchHtmlFile(`${__dirname}/admin/${page}`, '../..');
    }
}

/** Folder of the vis-2 widgets, relative to this file */
const widgetsSrcDir = 'src-widgets/';

/** Builds the widget set and copies it to widgets/<adapterName> */
async function buildWidgets(): Promise<void> {
    const src = `${__dirname}/${widgetsSrcDir}`;

    deleteFoldersRecursive(`${src}build`);
    deleteFoldersRecursive(`${__dirname}/widgets`);

    await installDependencies(src);
    // tsc checks the types first, then vite builds the bundle
    await buildReact(src, { rootDir: __dirname, vite: true, tsc: true });

    // index.html is only used by the development server.
    // The exclusion needs the same base folder as the include pattern, because the part before the first "*" is removed
    copyFiles([`${widgetsSrcDir}build/**/*`, `!${widgetsSrcDir}build/index.html`], `widgets/${adapterName}`);
}

/** Builds the projects selected on the command line, or all of them */
async function build(): Promise<void> {
    const buildAll = !process.argv.includes('--react') && !process.argv.includes('--widgets');
    if (buildAll || process.argv.includes('--react')) {
        await buildAdmin();
    }
    if (buildAll || process.argv.includes('--widgets')) {
        await buildWidgets();
    }
}

build().catch((e: unknown) => {
    console.error(`Cannot build: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
});
