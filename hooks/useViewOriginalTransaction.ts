import { useCallback, useEffect, useRef, useState } from "react";
import { Transaction } from "@/types/database";
import { createClient } from "@/utils/supabase/client";

/**
 * Lets the edit modal jump from a split child to its source transaction.
 *
 * The edit modal is closed first and the original is opened once the close has
 * finished, under a fresh `editModalKey`, to avoid the 300ms close-animation
 * race condition. Render the edit `<Modal>` with that key.
 */
export function useViewOriginalTransaction({
  isEditModalOpen,
  openEditModal,
  closeEditModal,
}: {
  isEditModalOpen: boolean;
  openEditModal: (transaction: Transaction) => void;
  closeEditModal: () => void;
}) {
  const [editModalKey, setEditModalKey] = useState(0);
  const pendingOriginalRef = useRef<Transaction | null>(null);

  useEffect(() => {
    if (!isEditModalOpen && pendingOriginalRef.current) {
      const tx = pendingOriginalRef.current;
      pendingOriginalRef.current = null;
      setEditModalKey((k) => k + 1);
      openEditModal(tx);
    }
  }, [isEditModalOpen, openEditModal]);

  const handleViewOriginal = useCallback(
    async (sourceId: string) => {
      const supabase = createClient();
      const { data } = await supabase
        .from("transactions")
        .select("*")
        .eq("id", sourceId)
        .single();

      if (!data) return;

      pendingOriginalRef.current = data as Transaction;
      closeEditModal();
    },
    [closeEditModal],
  );

  return { editModalKey, handleViewOriginal };
}
