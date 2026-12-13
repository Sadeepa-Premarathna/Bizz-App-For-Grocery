import { createContext, useContext, useState, useCallback, type ReactNode } from 'react';
import { storage, type StoredBranch } from '@/lib/storage';

export const DEFAULT_BRANCH: StoredBranch = {
  id: 'b0000000-0000-0000-0000-000000000001',
  name: 'Rajawaththa Super',
  branch_code: 'B1',
};

interface BranchContextValue {
  currentBranch: StoredBranch;
  loading: boolean;
  selectBranch: (branch: StoredBranch) => Promise<void>;
  clearBranch: () => Promise<void>;
}

const BranchContext = createContext<BranchContextValue | null>(null);

export function BranchProvider({ children }: { children: ReactNode }) {
  const [currentBranch, setCurrentBranch] = useState<StoredBranch>(DEFAULT_BRANCH);
  const loading = false;

  const selectBranch = useCallback(async (branch: StoredBranch) => {
    await storage.setBranch(branch);
    setCurrentBranch(branch);
  }, []);

  const clearBranch = useCallback(async () => {
    await storage.setBranch(DEFAULT_BRANCH);
    setCurrentBranch(DEFAULT_BRANCH);
  }, []);

  return (
    <BranchContext.Provider value={{ currentBranch, loading, selectBranch, clearBranch }}>
      {children}
    </BranchContext.Provider>
  );
}

export function useBranch() {
  const ctx = useContext(BranchContext);
  if (!ctx) throw new Error('useBranch must be used within BranchProvider');
  return ctx;
}
