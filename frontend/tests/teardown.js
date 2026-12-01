import { docker } from './docker';
import { apiContainer, webContainer } from './fixtures';
export default function teardown() {
    try {
        docker(['stop', '--timeout', '15', webContainer]);
        docker(['stop', '--timeout', '15', apiContainer]);
    }
    finally {
        docker(['compose', '--profile', 'tests', 'stop', 'postgres-test']);
    }
}
