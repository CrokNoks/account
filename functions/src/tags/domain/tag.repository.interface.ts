import { Tag } from './tag.entity';

export abstract class TagRepository {
  abstract findAllByAccount(accountId: string): Promise<Tag[]>;
  abstract findById(id: string): Promise<Tag | null>;
  /** Les étiquettes trouvées (visibles par l'appelant) parmi ces ids ; les absentes n'y sont pas. */
  abstract findByIds(ids: string[]): Promise<Tag[]>;
  abstract save(tag: Tag): Promise<void>;
  abstract delete(id: string): Promise<void>;
}
