// createWorkerAccounts.js
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import "dotenv/config"; // Автоматично читає файл .env
import { createClient } from "@supabase/supabase-js";

// Беремо змінні прямо з .env файлу
const SUPABASE_URL = process.env.VITE_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error(
    "❌ ПОМИЛКА: Не знайдено SUPABASE_URL або SUPABASE_SERVICE_ROLE_KEY у файлі .env",
  );
  process.exit(1);
}

// Використовуємо Service Role Key
const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

function cleanPhoneNumber(phone) {
  if (!phone) return null;
  // Видаляємо всі нецифрові символи (плюси, дужки, пробіли, дефіси)
  return phone.replace(/\D/g, "");
}

async function askPassword(id) {
  const silent = new Writable({ write(chunk, encoding, done) { done(); } });
  const prompt = createInterface({ input: process.stdin, output: silent, terminal: true, historySize: 0 });
  const abort = new AbortController();
  prompt.on("SIGINT", () => abort.abort());
  prompt.on("close", () => abort.abort());
  try {
    process.stdout.write("Worker #" + id + " - paste unique password (16+ chars, Enter skips): ");
    const password = await prompt.question("", { signal: abort.signal });
    if (!password) return null;
    if (password.trim().length < 16) throw new Error("Invalid password");
    return password;
  } finally {
    prompt.close();
    process.stdout.write("\n");
  }
}

async function createAccounts() {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Interactive terminal required");
  }
  console.log("Starting account creation process...");

  // 1. Отримуємо всіх людей, у яких є номер телефону
  const { data: people, error: fetchError } = await supabase
    .from("people")
    .select("id, name, phone, user_id")
    .not("phone", "is", null);

  if (fetchError) {
    console.error("Error fetching people.");
    process.exitCode = 1;
    return;
  }

  console.log(`Found ${people.length} people with phone numbers.`);

  let successCount = 0;
  let errorCount = 0;

  for (const person of people) {
    const rawPhone = person.phone;
    const cleanPhone = cleanPhoneNumber(rawPhone);

    if (!cleanPhone || cleanPhone.length < 4) {
      console.log("Skipping invalid phone for worker", person.id);
      continue;
    }

    // Якщо в таблиці вже є прив'язаний user_id, пропускаємо
    if (person.user_id) {
      console.log(
        `Skipping ${person.name}: Account already exists (user_id is present)`,
      );
      continue;
    }

    // Формуємо логін
    const loginEmail = `${cleanPhone}@flooringboss.app`;

    const nameParts = person.name.trim().split(/\s+/);
    const lastName = nameParts[nameParts.length - 1].toUpperCase();
    const password = await askPassword(person.id);
    if (!password) continue;

    try {
      // 2. Створюємо користувача в Supabase Auth
      const { data: authData, error: authError } =
        await supabase.auth.admin.createUser({
          email: loginEmail,
          password,
          email_confirm: true,
          user_metadata: {
            first_name: nameParts[0],
            last_name: lastName,
            full_name: person.name,
            person_id: person.id,
          },
        });

      if (authError) {
        console.error("Auth creation failed for worker", person.id);
        errorCount++;
        continue;
      }

      // 3. Оновлюємо запис у таблиці 'people', додаючи ID створеного акаунта
      const { error: updateError } = await supabase
        .from("people")
        .update({ user_id: authData.user.id })
        .eq("id", person.id)
        .is("user_id", null)
        .eq("phone", rawPhone)
        .select("id")
        .single();

      if (updateError) {
        console.error("Auth created but link unconfirmed. Review worker", person.id);
        errorCount++;
      } else {
        console.log(`✅ Success: ${person.name}`);
        successCount++;
      }
    } catch {
      console.error("Account state unconfirmed. Review worker", person.id);
      errorCount++;
    }
  }

  if (errorCount) process.exitCode = 1;
  console.log("--- Process Completed ---");
  console.log(`Successfully created: ${successCount}`);
  console.log(`Errors encountered: ${errorCount}`);
}

createAccounts().catch(() => {
  console.error("Stopped. Use an interactive terminal and a unique password of 16+ characters per worker.");
  process.exitCode = 1;
});
