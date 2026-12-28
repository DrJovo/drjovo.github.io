import { Page } from './parts';
export default function Rest({ page }: { page: string; a?: string; b?: string }) { return <Page title={page} tab={page} />; }
