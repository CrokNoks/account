export interface Account {
  id: string;
  name: string;
  /** Propriétaire du compte : seul lui peut le modifier et le partager. */
  ownerId: string;
  initialBalance: string;
  balance?: string;
  /** Droit de l'utilisateur sur ce compte, quand l'API le fournit (absent : propriétaire ou inconnu). */
  permission?: 'owner' | 'write' | 'read';
}

export interface AccountShare {
  id: string;
  accountId: string;
  userEmail: string;
  role: 'owner' | 'viewer' | 'editor';
  createdAt: string;
}
