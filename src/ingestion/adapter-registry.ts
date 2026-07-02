import { Injectable } from '@nestjs/common';
import { SourceAdapter } from './source-adapter.interface';

/**
 * The DI-owned map of source → adapter. Per-source adapters (commits 04–09)
 * register themselves here at bootstrap; the service looks them up by name.
 */
@Injectable()
export class AdapterRegistry {
  private readonly adapters = new Map<string, SourceAdapter>();

  register(adapter: SourceAdapter): void {
    if (this.adapters.has(adapter.source)) {
      throw new Error(
        `Adapter already registered for source "${adapter.source}"`,
      );
    }
    this.adapters.set(adapter.source, adapter);
  }

  get(source: string): SourceAdapter | undefined {
    return this.adapters.get(source);
  }

  list(): string[] {
    return [...this.adapters.keys()];
  }
}
