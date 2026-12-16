import { SupabaseClient } from '@supabase/supabase-js';
import { ConflictError, ForbiddenError } from '../../shared/domain/errors';
import { Tag } from '../domain/tag.entity';
import { SupabaseTagRepository } from './supabase-tag.repository';

const makeTag = () =>
  Tag.create({
    accountId: 'acc-1',
    name: 'Vacances',
    color: '#ff0000',
  });

const repoWith = (error: { code?: string; message: string } | null) => {
  const upsert = jest.fn().mockResolvedValue({ error });
  const supabase = { from: jest.fn().mockReturnValue({ upsert }) };
  return {
    repository: new SupabaseTagRepository(
      supabase as unknown as SupabaseClient,
    ),
    supabase,
  };
};

describe('SupabaseTagRepository.save', () => {
  it('saves a tag', async () => {
    const { repository, supabase } = repoWith(null);
    await expect(repository.save(makeTag())).resolves.toBeUndefined();
    expect(supabase.from).toHaveBeenCalledWith('tags');
  });

  it('turns the unique violation (23505) of the tag name into a ConflictError', async () => {
    const { repository } = repoWith({
      code: '23505',
      message:
        'duplicate key value violates unique constraint "tags_account_id_name_key"',
    });
    const result = repository.save(makeTag());
    await expect(result).rejects.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toThrow('A tag with this name already exists');
  });

  it('turns an RLS refusal (42501) into a ForbiddenError', async () => {
    const { repository } = repoWith({
      code: '42501',
      message: 'new row violates row-level security policy for table "tags"',
    });
    await expect(repository.save(makeTag())).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it('keeps any other database error as is', async () => {
    const { repository } = repoWith({ code: '42P01', message: 'boom' });
    const result = repository.save(makeTag());
    await expect(result).rejects.not.toBeInstanceOf(ConflictError);
    await expect(result).rejects.toThrow('boom');
  });
});

describe('SupabaseTagRepository.findByIds', () => {
  it('reads the ids in chunks of 100 (URL length)', async () => {
    const inFn = jest.fn().mockReturnValue({
      returns: () =>
        Promise.resolve({
          data: [
            {
              id: 't1',
              account_id: 'acc-1',
              name: 'Vacances',
              color: '#ff0000',
              created_at: '2026-01-01T00:00:00.000Z',
              updated_at: '2026-01-01T00:00:00.000Z',
            },
          ],
          error: null,
        }),
    });
    const repository = new SupabaseTagRepository({
      from: () => ({ select: () => ({ in: inFn }) }),
    } as unknown as SupabaseClient);
    const ids = Array.from({ length: 101 }, (_, i) => `tag-${i}`);

    const found = await repository.findByIds(ids);

    expect(
      inFn.mock.calls.map(([, chunk]) => (chunk as string[]).length),
    ).toEqual([100, 1]);
    expect(found).toHaveLength(2);
  });
});

describe('SupabaseTagRepository findById', () => {
  const repoReading = (result: { data: unknown; error: unknown }) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      returns: () => chain,
      single: () => Promise.resolve(result),
    };
    return new SupabaseTagRepository({
      from: () => chain,
    } as unknown as SupabaseClient);
  };

  it('returns null when no row matches (PGRST116, also what RLS gives)', async () => {
    const repository = repoReading({
      data: null,
      error: { code: 'PGRST116', message: 'no rows' },
    });

    await expect(repository.findById('id-1')).resolves.toBeNull();
  });

  it('throws when the database fails (never a 404 for an outage)', async () => {
    const repository = repoReading({
      data: null,
      error: { code: '08006', message: 'connection failure' },
    });

    await expect(repository.findById('id-1')).rejects.toThrow(
      'connection failure',
    );
  });
});
