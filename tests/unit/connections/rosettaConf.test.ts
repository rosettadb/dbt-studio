// `${db-<field>-<name>}` is the Rosetta CLI's own way to write a reference.
/* eslint-disable no-template-curly-in-string */
import { credentialStore } from './characterization/mocks';
import {
  rosettaConfEntryOf,
  rosettaEnvironmentOf,
  rosettaSupportOf,
} from '../../../src/connections/registry.main';

// How the Rosetta CLI reaches Studio's saved connections: the entry each
// kind of database writes into a CLI config, and what the CLI then needs in
// its environment. A secret is a reference or a file, never a value.

// Called with the label and the secret; only the label decides the path.
const secretFile = jest.fn(async (label: string) => `/run/secrets/${label}`);
const ctx = { secretFile };

beforeEach(() => {
  credentialStore.clear();
  secretFile.mockClear();
});

describe('which saved connections the Rosetta CLI can reach', () => {
  it('reaches the databases that are query-only in Studio through JDBC', () => {
    expect(rosettaSupportOf({ type: 'mysql', name: 'shop' } as any)).toEqual({
      supported: true,
    });
    expect(rosettaSupportOf({ type: 'sqlite', name: 'file' } as any)).toEqual({
      supported: true,
    });
    expect(rosettaSupportOf({ type: 'spanner', name: 'span' } as any)).toEqual({
      supported: true,
    });
    expect(
      rosettaSupportOf({
        type: 'oracle',
        name: 'ora',
        connectMode: 'basic',
      } as any),
    ).toEqual({ supported: true });
  });

  it('says why an Oracle wallet connection cannot be used', () => {
    const support = rosettaSupportOf({
      type: 'oracle',
      name: 'ora',
      connectMode: 'wallet',
    } as any);
    expect(support.supported).toBe(false);
    expect((support as { reason: string }).reason).toContain('wallet');
  });

  it('does not know a kind of connection nobody registered', () => {
    expect(rosettaSupportOf({ type: 'nosuchdb', name: 'x' } as any)).toEqual({
      supported: false,
      reason: 'Unsupported connection type: nosuchdb',
    });
    return expect(
      rosettaConfEntryOf({ type: 'nosuchdb', name: 'x' } as any, 'source', ctx),
    ).rejects.toThrow('Unsupported connection type: nosuchdb');
  });
});

describe('the entry of a connection in a Rosetta CLI config', () => {
  it('MySQL: host, port, database and login as references', async () => {
    expect(
      await rosettaConfEntryOf(
        {
          type: 'mysql',
          name: 'shop',
          host: 'db.example.com',
          port: 3306,
          database: 'sales',
          schema: '',
          username: '',
          password: '',
        } as any,
        'source',
        ctx,
      ),
    ).toEqual({
      name: 'source',
      databaseName: '${db-dbname-shop}',
      schemaName: '${db-dbname-shop}',
      dbType: 'mysql',
      url: 'jdbc:mysql://${db-host-shop}:${db-port-shop}/${db-dbname-shop}',
      userName: '${db-user-shop}',
      password: '${db-password-shop}',
    });
  });

  it('MySQL with SSL asks the driver for it', async () => {
    const entry = await rosettaConfEntryOf(
      { type: 'mysql', name: 'shop', ssl: true } as any,
      'target',
      ctx,
    );
    expect(entry.url).toBe(
      'jdbc:mysql://${db-host-shop}:${db-port-shop}/${db-dbname-shop}?sslMode=REQUIRED',
    );
  });

  it('SQLite: the file, and nothing else', async () => {
    expect(
      await rosettaConfEntryOf(
        {
          type: 'sqlite',
          name: 'notes',
          database_path: '/data/notes.sqlite',
          short_database_path: 'notes.sqlite',
        } as any,
        'target',
        ctx,
      ),
    ).toEqual({
      name: 'target',
      databaseName: '',
      schemaName: '',
      dbType: 'sqlite',
      url: 'jdbc:sqlite:/data/notes.sqlite',
    });
  });

  it('Oracle, basic: the thin URL of the service, the user schema in upper case', async () => {
    credentialStore.set('db-user-ora', 'scott');
    expect(
      await rosettaConfEntryOf(
        {
          type: 'oracle',
          name: 'ora',
          connectMode: 'basic',
          host: 'ora.example.com',
          port: 1521,
          serviceName: 'FREEPDB1',
          username: '',
          password: '',
          database: '',
          schema: '',
        } as any,
        'source',
        ctx,
      ),
    ).toEqual({
      name: 'source',
      databaseName: 'FREEPDB1',
      schemaName: 'SCOTT',
      dbType: 'oracle',
      url: 'jdbc:oracle:thin:@//ora.example.com:1521/FREEPDB1',
      userName: '${db-user-ora}',
      password: '${db-password-ora}',
    });
  });

  it('Oracle with TLS, and with a connect string', async () => {
    const tls = await rosettaConfEntryOf(
      {
        type: 'oracle',
        name: 'ora',
        connectMode: 'basic',
        host: 'ora.example.com',
        port: 2484,
        serviceName: 'PROD',
        tls: true,
        username: 'app',
        schema: 'SALES',
      } as any,
      'source',
      ctx,
    );
    expect(tls.url).toBe('jdbc:oracle:thin:@tcps://ora.example.com:2484/PROD');
    expect(tls.schemaName).toBe('SALES');

    const connectString = await rosettaConfEntryOf(
      {
        type: 'oracle',
        name: 'ora',
        connectMode: 'connectString',
        connectString: ' //ora.example.com:1521/PROD ',
        username: 'app',
      } as any,
      'source',
      ctx,
    );
    expect(connectString.url).toBe(
      'jdbc:oracle:thin:@//ora.example.com:1521/PROD',
    );
  });

  it('Oracle with a wallet is refused with the reason', async () => {
    await expect(
      rosettaConfEntryOf(
        { type: 'oracle', name: 'ora', connectMode: 'wallet' } as any,
        'source',
        ctx,
      ),
    ).rejects.toThrow('wallet');
  });

  it('Spanner with a service account: the key goes into a file, not into the config', async () => {
    credentialStore.set('db-spanner-span', '{"type":"service_account"}');
    const entry = await rosettaConfEntryOf(
      {
        type: 'spanner',
        name: 'span',
        project: 'my-project',
        instance: 'my-instance',
        database: 'orders',
        schema: '',
        authMethod: 'service-account',
        keyfile: 'db-spanner-span',
      } as any,
      'target',
      ctx,
    );

    expect(secretFile).toHaveBeenCalledWith(
      'spanner-key.json',
      '{"type":"service_account"}',
    );
    expect(entry).toEqual({
      name: 'target',
      databaseName: 'orders',
      schemaName: '',
      dbType: 'spanner',
      url: 'jdbc:cloudspanner:/projects/my-project/instances/my-instance/databases/orders;credentials=/run/secrets/spanner-key.json',
    });
    expect(JSON.stringify(entry)).not.toContain('service_account');
  });

  it('Spanner with application default credentials, and on the emulator', async () => {
    const adc = await rosettaConfEntryOf(
      {
        type: 'spanner',
        name: 'span',
        project: 'my-project',
        instance: 'my-instance',
        database: 'orders',
        schema: 'public',
        authMethod: 'adc',
      } as any,
      'source',
      ctx,
    );
    expect(adc.url).toBe(
      'jdbc:cloudspanner:/projects/my-project/instances/my-instance/databases/orders',
    );
    expect(adc.schemaName).toBe('public');

    const emulator = await rosettaConfEntryOf(
      {
        type: 'spanner',
        name: 'span',
        project: 'test',
        instance: 'test',
        database: 'testdb',
        schema: '',
        authMethod: 'emulator',
        emulatorHost: 'localhost:9010',
      } as any,
      'source',
      ctx,
    );
    expect(emulator.url).toBe(
      'jdbc:cloudspanner://localhost:9010/projects/test/instances/test/databases/testdb?autoConfigEmulator=true',
    );
    expect(secretFile).not.toHaveBeenCalled();
  });

  it('Spanner with a service account but no key in the keystore says so', async () => {
    await expect(
      rosettaConfEntryOf(
        {
          type: 'spanner',
          name: 'span',
          project: 'my-project',
          instance: 'my-instance',
          database: 'orders',
          authMethod: 'service-account',
          keyfile: 'db-spanner-span',
        } as any,
        'source',
        ctx,
      ),
    ).rejects.toThrow('was not found in the keystore');
  });

  it('Kinetica: the database name its JDBC driver lists tables under, whatever the connection calls it', async () => {
    const entry = await rosettaConfEntryOf(
      {
        type: 'kinetica',
        name: 'gpu',
        host: 'kinetica.example.com',
        port: 9191,
        // What the connection form fills in.
        database: 'public',
        schema: '',
        username: '',
        password: '',
      } as any,
      'source',
      ctx,
    );
    expect(entry).toEqual({
      name: 'source',
      databaseName: 'kinetica',
      schemaName: '${db-schema-gpu}',
      dbType: 'kinetica',
      url: 'jdbc:kinetica:URL=http://kinetica.example.com:9191',
      userName: '${db-user-gpu}',
      password: '${db-password-gpu}',
    });
    // The file keeps the order the CLI's own examples have.
    expect(Object.keys(entry).slice(0, 3)).toEqual([
      'name',
      'databaseName',
      'schemaName',
    ]);
  });

  it('a database dbt projects use gets the entry its project main.conf gets, under the given name', async () => {
    const entry = await rosettaConfEntryOf(
      {
        type: 'postgres',
        name: 'warehouse',
        host: 'pg.example.com',
        port: 5432,
        database: 'analytics',
        schema: 'public',
        username: '',
        password: '',
      } as any,
      'target',
      ctx,
    );
    expect(entry).toEqual({
      name: 'target',
      databaseName: '${db-dbname-warehouse}',
      schemaName: '${db-schema-warehouse}',
      dbType: 'postgres',
      url: 'jdbc:postgresql://${db-host-warehouse}:${db-port-warehouse}/${db-dbname-warehouse}?currentSchema=${db-schema-warehouse}',
      userName: '${db-user-warehouse}',
      password: '${db-password-warehouse}',
    });
  });
});

describe('what the CLI needs in its environment to read an entry', () => {
  const connection = {
    type: 'postgres',
    name: 'warehouse',
    host: 'pg.example.com',
    port: 5432,
    database: 'analytics',
    schema: 'public',
    username: '',
    password: '',
  } as any;

  it('takes secrets from the keystore and the rest from the connection', async () => {
    credentialStore.set('db-user-warehouse', 'reporter');
    credentialStore.set('db-password-warehouse', 's3cret');
    const entry = await rosettaConfEntryOf(connection, 'source', ctx);

    expect(await rosettaEnvironmentOf(connection, entry)).toEqual({
      'db-dbname-warehouse': 'analytics',
      'db-schema-warehouse': 'public',
      'db-host-warehouse': 'pg.example.com',
      'db-port-warehouse': '5432',
      'db-user-warehouse': 'reporter',
      'db-password-warehouse': 's3cret',
    });
  });

  it('leaves out what has no value, and what belongs to another connection', async () => {
    const env = await rosettaEnvironmentOf(connection, {
      name: 'source',
      databaseName: '${db-dbname-warehouse}',
      schemaName: '',
      dbType: 'postgres',
      url: 'jdbc:postgresql://${db-host-other}/x',
      password: '${db-password-warehouse}',
    });
    // No password in the keystore: nothing is set, the CLI reports the login.
    expect(env).toEqual({ 'db-dbname-warehouse': 'analytics' });
  });
});
