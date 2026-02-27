declare module 'pg' {
  export interface QueryResult<R = any> {
    rows: R[];
    rowCount: number;
  }

  export class Pool {
    constructor(config?: { connectionString?: string });
    query<R = any>(text: string, params?: unknown[]): Promise<QueryResult<R>>;
    connect(): Promise<{
      query<R = any>(text: string, params?: unknown[]): Promise<QueryResult<R>>;
      release(): void;
    }>;
    end(): Promise<void>;
  }

  const pg: {
    Pool: typeof Pool;
  };

  export default pg;
}
