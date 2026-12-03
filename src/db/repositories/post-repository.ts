import type { Board } from '../../types/board';
import type { Post } from '../../types/post';

export type RepositoryErrorKind = 'validation' | 'not-found' | 'unavailable';

export interface RepositoryError {
  kind: RepositoryErrorKind;
  message: string;
  fieldErrors?: Partial<Record<'title' | 'content', string>>; // present when kind === 'validation'
}

export type RepositoryResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: RepositoryError };

export interface CreatePostInput {
  boardId: string;
  title: string;
  content: string;
  // No mutationId field: the repository generates it.
}

export interface PostRepository {
  listBoards(): Promise<RepositoryResult<Board[]>>;
  listPostsByBoard(boardId: string): Promise<RepositoryResult<Post[]>>;
  createPost(input: CreatePostInput): Promise<RepositoryResult<Post>>;
}
