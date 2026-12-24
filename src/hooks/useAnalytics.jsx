import { useState, useEffect } from "react";
import { supabase } from "../supabaseClient";

export const useAnalytics = () => {
  const [stats, setStats] = useState({
    totalIncome: 0,
    prevMonthIncome: 0,
    totalPayouts: 0,
    activeProjects: 0,
    projectsBreakdown: [],
    materialsUsed: 0,
    prevWeekMaterials: 0,
    materialsUsage: [],
    personStats: [],
  });
  const [loading, setLoading] = useState(true);

  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setFailed(false);
    const fetchStats = async () => {
      setLoading(true);
      try {
        const [
          incomeRes,
          prevIncomeRes,
          payoutsRes,
          projectsRes,
          breakdownRes,
          materialsRes,
          prevMaterialsRes,
          materialsUsageRes,
          personStatsRes,
        ] = await Promise.all([
          supabase.rpc("get_total_income_current_month"),
          supabase.rpc("get_total_income_previous_month"),
          supabase.rpc("get_total_payouts_current_month"),
          supabase.rpc("get_active_projects_count"),
          supabase.rpc("get_active_projects_breakdown"),
          supabase.rpc("get_materials_used_this_week"),
          supabase.rpc("get_materials_used_last_week"),
          supabase.rpc("get_materials_usage_stats"), // Виклик функції
          supabase.rpc("get_person_stats"), // Виклик функції
        ]);

        if (!active) return;
        if (incomeRes.error) throw incomeRes.error;
        if (prevIncomeRes.error) throw prevIncomeRes.error;
        if (payoutsRes.error) throw payoutsRes.error;
        if (projectsRes.error) throw projectsRes.error;
        if (breakdownRes.error) throw breakdownRes.error;
        if (materialsRes.error) throw materialsRes.error;
        if (prevMaterialsRes.error) throw prevMaterialsRes.error;
        if (materialsUsageRes.error) throw materialsUsageRes.error; // Обробка помилки
        if (personStatsRes.error) throw personStatsRes.error; // Обробка помилки

        setStats({
          totalIncome: incomeRes.data[0]?.total_income || 0,
          prevMonthIncome: prevIncomeRes.data[0]?.total_income || 0,
          totalPayouts: payoutsRes.data[0]?.total_payouts || 0,
          activeProjects: projectsRes.data[0]?.active_projects_count || 0,
          projectsBreakdown: breakdownRes.data || [],
          materialsUsed: materialsRes.data[0]?.materials_used_count || 0,
          prevWeekMaterials:
            prevMaterialsRes.data[0]?.materials_used_count || 0,
          materialsUsage: materialsUsageRes.data || [],
          personStats: personStatsRes.data || [],
        });
      } catch {
        if (active) setFailed(true);
      } finally {
        if (active) setLoading(false);
      }
    };
    fetchStats();
    return () => { active = false; };
  }, [attempt]);

  return { stats, loading, failed, retry: () => setAttempt(value => value + 1) };
};
