// src/services/workTypeService.js
import { supabase } from "../supabaseClient";
import toast from "react-hot-toast";

const createLocalDate = (dateString) => {
  if (!dateString) return new Date();
  const [year, month, day] = dateString.split("-").map(Number);
  return new Date(year, month - 1, day);
};

const findOrCreateInvoiceTable = async (personId, date) => {
  const month = date.toLocaleString("en-US", { month: "long" });
  const year = date.getFullYear();
  const day = date.getDate();

  let tableName;
  if (day <= 15) {
    tableName = `${month} 1-15 ${year}`;
  } else {
    const lastDay = new Date(
      date.getFullYear(),
      date.getMonth() + 1,
      0,
    ).getDate();
    tableName = `${month} 16-${lastDay} ${year}`;
  }

  const { data: existingTable, error: findError } = await supabase
    .from("invoice_tables")
    .select("id")
    .eq("person_id", personId)
    .eq("name", tableName)
    .maybeSingle();

  if (findError) {
    throw findError;
  }

  if (existingTable) {
    return existingTable;
  }

  const { data: newTable, error: createError } = await supabase
    .from("invoice_tables")
    .insert({ person_id: personId, name: tableName })
    .select("id")
    .single();

  if (createError) {
    throw createError;
  }
  return newTable;
};

async function syncWorkInvoice(work, { skipUnpricedInvoice = false } = {}) {
  const { data: existing, error: lookupError } = await supabase.from("invoices")
    .select("id").eq("work_type_id", work.id).maybeSingle();
  if (lookupError) throw lookupError;
  if (skipUnpricedInvoice && work.payment_amount == null && !existing) return;

  if (!work.person_id) {
    if (existing) {
      const { data, error } = await supabase.from("invoices")
        .delete().eq("id", existing.id).eq("work_type_id", work.id)
        .select("id").maybeSingle();
      if (error || !data) throw error || new Error("Invoice deletion was not confirmed.");
    }
    return;
  }

  const { data: address, error: addressError } = await supabase.from("addresses")
    .select("date, address, store_id").eq("id", work.address_id).single();
  if (addressError || !address) throw addressError || new Error("Address not found.");

  const date = work.date || address.date;
  if (!date) throw new Error("A work date is required to place the invoice.");
  const table = await findOrCreateInvoiceTable(work.person_id, createLocalDate(date));
  if (!table?.id) throw new Error("Invoice table not found.");

  const fields = { invoice_table_id: table.id, total_income: work.payment_amount, date };
  const operation = existing
    ? supabase.from("invoices").update(fields).eq("id", existing.id).eq("work_type_id", work.id)
    : supabase.from("invoices").insert({
      ...fields, address: address.address, work_type_id: work.id, store_id: address.store_id,
    });
  const { data, error } = await operation.select("id").maybeSingle();
  if (error || !data) throw error || new Error("Invoice save was not confirmed.");
}

export const addWorkTypeAndInvoice = async (workTypeData, onWorkSaved) => {
  const { data: newWorkType, error } = await supabase
    .from("work_types")
    .insert(workTypeData)
    .select("*, work_type_templates(name), people(name)")
    .single();

  if (error || !newWorkType) {
    toast.error(error?.message || "Work creation could not be confirmed.");
    return null;
  }

  onWorkSaved?.(newWorkType);
  try {
    if (newWorkType.person_id) await syncWorkInvoice(newWorkType);
    toast.success("Work type added!");
  } catch {
    toast.error("Work added. Invoice sync failed. Use Save on the existing work to retry.");
  }
  return newWorkType;
};

export const updateWorkTypeAndInvoice = async (workType, onWorkSaved, { syncInvoice = true, skipUnpricedInvoice = false, assignUnassigned = false } = {}) => {
  const query = supabase.from("work_types")
    .update(assignUnassigned ? { person_id: workType.person_id } : {
      work_type_template_id: workType.work_type_template_id,
      ...(Object.hasOwn(workType, "custom_name") ? { custom_name: workType.custom_name } : {}),
      notes: workType.notes,
      ...(syncInvoice ? {
        person_id: workType.person_id || null,
        payment_amount: workType.payment_amount,
        date: workType.date || null,
      } : {}),
    })
    .eq("id", workType.id);
  const { data: saved, error: workTypeError } = await (assignUnassigned
    ? query.is("person_id", null).select("id, address_id, person_id, payment_amount, date")
    : query.select("id")).maybeSingle();

  if (workTypeError || !saved) {
    toast.error(workTypeError?.message || "Work update could not be confirmed.");
    return false;
  }

  onWorkSaved?.();
  if (!syncInvoice) return true;
  try {
    await syncWorkInvoice(assignUnassigned ? saved : workType, { skipUnpricedInvoice });
    return true;
  } catch {
    return false;
  }
};

export const deleteWorkTypeAndInvoice = async (workTypeId) => {
  // Capture the related invoices first. In production the work FK uses ON DELETE SET NULL.
  const { data: invoices, error: lookupError } = await supabase
    .from("invoices").select("id").eq("work_type_id", workTypeId);
  if (lookupError) {
    toast.error("Could not check the associated invoices. Work was not deleted.");
    return false;
  }

  const { data: deleted, error: workTypeError } = await supabase
    .from("work_types").delete().eq("id", workTypeId).select("id").maybeSingle();
  if (workTypeError || !deleted) {
    toast.error("Work deletion was not confirmed. Associated invoices were kept.");
    return false;
  }

  const ids = (invoices ?? []).map(invoice => invoice.id);
  if (ids.length) {
    try {
      const { data: cleaned, error } = await supabase.from("invoices")
        .delete().in("id", ids).is("work_type_id", null).select("id");
      if (error || cleaned?.length !== ids.length) {
        toast.error("Work deleted. Invoice cleanup was incomplete; review the invoice list.");
        return true;
      }
    } catch {
      toast.error("Work deleted. Invoice cleanup was incomplete; review the invoice list.");
      return true;
    }
  }
  toast.success("Work type deleted.");
  return true;
};
