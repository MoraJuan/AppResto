import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { docker, tools } from './docker';
import { catalogOwnerEmail, catalogEmployeeEmail, catalogOwnerEmail2, catalogOwnerEmail3, catalogExtensionsOwnerEmail, diningOwnerEmail, financialOwnerEmail, inventoryOwnerEmail, apiContainer, apiOrigin, employeeEmail, nginxOrigin, origin, otherOwnerEmail, ownerEmail, password, webContainer } from './fixtures';
function createTrade(name, slug, email, person) {
    const output = tools(['go', 'run', './cmd/admin', 'alta', '--comercio', name, '--slug', slug, '--sucursal', 'Principal', '--nombre', person, '--email', email], `${password}\n`);
    return JSON.parse(output.slice(output.indexOf('{')));
}
export default async function setup() {
    docker(['compose', '--profile', 'tests', 'up', '-d', '--wait', 'postgres-test']);
    tools(['go', 'run', './cmd/admin', 'provision-db']);
    tools(['goose', 'up']);
    tools(['goose', 'reset']);
    tools(['goose', 'up']);
    tools(['go', 'run', './cmd/admin', 'crear-plataforma', '--nombre', 'Platform Web', '--email', 'platform-web@example.test'], `${password}\n`);
    const a = createTrade('Resto Web Uno', 'resto-web-uno', ownerEmail, 'Propietario Web');
    const b = createTrade('Resto Web Dos', 'resto-web-dos', ownerEmail, 'Propietario Web');
    const other = createTrade('Resto Ajeno', 'resto-web-ajeno', otherOwnerEmail, 'Otro propietario');
    const service = createTrade('Resto Servicio', 'resto-servicio', 'service-web@example.test', 'Responsable Servicio');
    const dining = createTrade('Resto Dining E2E', 'resto-dining-e2e', diningOwnerEmail, 'Responsable Dining E2E');
    const financial = createTrade('Resto Financial E2E', 'resto-financial-e2e', financialOwnerEmail, 'Responsable Financial E2E');
    const inventory = createTrade('Resto Inventory E2E', 'resto-inventory-e2e', inventoryOwnerEmail, 'Responsable Inventory E2E');
    const catalog = createTrade('Resto Catalogo', 'resto-catalogo', catalogOwnerEmail, 'Propietario Catalogo');
    const catalogOwner2 = createTrade('Resto Auxiliar Dos', 'resto-auxiliar-dos', catalogOwnerEmail2, 'Propietario Catalogo Dos');
    const catalogOwner3 = createTrade('Resto Auxiliar Tres', 'resto-auxiliar-tres', catalogOwnerEmail3, 'Propietario Catalogo Tres');
    const catalogExtensions = createTrade('Resto Extensiones E2E', 'resto-extensiones-e2e', catalogExtensionsOwnerEmail, 'Propietario Extensiones E2E');
    for (const auxiliary of [catalogOwner2, catalogOwner3]) {
        const sql = `INSERT INTO miembro_comercio(id, comercio_id, usuario_id, rol) VALUES ('${randomUUID()}', '${catalog.comercio_id}', '${auxiliary.usuario_id}', 'propietario')`;
        docker(['compose', 'exec', '-T', 'postgres-test', 'psql', '-U', 'test_admin', '-d', 'app_resto_test', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
    }
    mkdirSync(resolve('test-results'), { recursive: true });
    writeFileSync(resolve('test-results/fixtures.json'), JSON.stringify({ a, b, other, catalog, service, dining, financial, inventory, catalogExtensions }));
    docker(['compose', 'build', 'api']);
    docker(['run', '--detach', '--rm', '--name', apiContainer, '--network', 'app-resto_default', '--publish', '127.0.0.1:18080:8080',
        '--env', 'DATABASE_URL=postgres://app_resto_app:integration_app_password@postgres-test:5432/app_resto_test?sslmode=disable',
        '--env', 'APP_ENV=development', '--env', `ALLOWED_ORIGINS=${origin},${nginxOrigin}`, '--env', 'SESSION_TTL=24h', 'app-resto-api']);
    try {
        let ready = false;
        for (let i = 0; i < 40; i++) {
            try {
                ready = (await fetch(`${apiOrigin}/health/ready`)).ok;
            }
            catch { /* process may still be starting */ }
            if (ready)
                break;
            await new Promise(resolve => setTimeout(resolve, 250));
        }
        if (!ready)
            throw new Error('Test API did not become ready');
        const login = await fetch(`${apiOrigin}/api/v1/auth/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: ownerEmail, password }) });
        if (!login.ok)
            throw new Error('Could not authenticate test fixture owner');
        const cookie = login.headers.getSetCookie()[0].split(';')[0];
        const { csrf_token } = await login.json();
        const headers = { Origin: origin, Cookie: cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf_token };
        const employee = await fetch(`${apiOrigin}/api/v1/comercios/${a.comercio_id}/miembros`, { method: 'POST', headers, body: JSON.stringify({ email: employeeEmail, nombre: 'Empleado Web', password, rol: 'mozo' }) });
        if (!employee.ok)
            throw new Error('Could not create test employee');
        await fetch(`${apiOrigin}/api/v1/auth/logout`, { method: 'POST', headers });
        const catalogLogin = await fetch(`${apiOrigin}/api/v1/auth/login`, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify({ email: catalogOwnerEmail, password }) });
        if (!catalogLogin.ok)
            throw new Error('Could not authenticate catalog fixture owner');
        const catalogCookie = catalogLogin.headers.getSetCookie()[0].split(';')[0];
        const catalogSession = await catalogLogin.json();
        const catalogHeaders = { Origin: origin, Cookie: catalogCookie, 'Content-Type': 'application/json', 'X-CSRF-Token': catalogSession.csrf_token };
        const catalogEmployee = await fetch(`${apiOrigin}/api/v1/comercios/${catalog.comercio_id}/miembros`, { method: 'POST', headers: catalogHeaders, body: JSON.stringify({ email: catalogEmployeeEmail, nombre: 'Empleado Catalogo', password, rol: 'mozo' }) });
        if (!catalogEmployee.ok)
            throw new Error('Could not create catalog fixture employee');
        await fetch(`${apiOrigin}/api/v1/auth/logout`, { method: 'POST', headers: catalogHeaders });
        docker(['compose', 'build', 'web']);
        docker(['run', '--detach', '--rm', '--name', webContainer, '--network', 'app-resto_default', '--publish', '127.0.0.1:5175:8080', '--env', `API_UPSTREAM=${apiContainer}:8080`, 'app-resto-web']);
    }
    catch (error) {
        const runningWeb = docker(['ps', '--filter', `name=^/${webContainer}$`, '--format', '{{.ID}}']).trim();
        if (runningWeb)
            docker(['stop', '--timeout', '15', webContainer]);
        docker(['stop', '--timeout', '15', apiContainer]);
        throw error;
    }
}
