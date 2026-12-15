// src/components/Header/Header.jsx
import { useState, useEffect, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../../supabaseClient";
import {
  FaProjectDiagram,
  FaUsers,
  FaCalendarAlt,
  FaCog,
  FaSignOutAlt,
  FaBars,
  FaTimes,
  FaBell,
  FaCheckDouble,
  FaFileInvoice,
  FaBuilding,
} from "react-icons/fa";
import { useAuth } from "../../contexts/AuthContext";
import styles from "./Header.module.css";

const Header = () => {
  const { user, userRole, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const notifRef = useRef(null);
  const menuRef = useRef(null);
  const menuButtonRef = useRef(null);
  const closeButtonRef = useRef(null);
  const notifButtonRef = useRef(null);

  const navLinkProps = (path, related = []) => {
    const currentPath = location.pathname;
    const active = [path, ...related].some((prefix) =>
      currentPath === prefix || currentPath.startsWith(prefix + "/"),
    );
    return {
      className: active ? styles.navLink + " " + styles.activeLink : styles.navLink,
      "aria-current": active ? (currentPath === path ? "page" : "location") : undefined,
    };
  };

  const handleLogout = async () => {
    try {
      await signOut();
    } catch (error) {
      console.error("Помилка при виході:", error);
    }
  };

  const toggleMobileMenu = () => {
    setIsMobileMenuOpen((open) => !open);
  };

  const closeMobileMenu = () => {
    setIsMobileMenuOpen(false);
    setIsNotifOpen(false);
  };

  useEffect(() => {
    setIsMobileMenuOpen(false);
    setIsNotifOpen(false);
  }, [location.key]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;

    const narrow = window.matchMedia("(max-width: 992px)");
    const activeMenu = menuRef.current;
    const trigger = menuButtonRef.current;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();

    const closeOnDesktop = (event) => {
      if (!event.matches) closeMobileMenu();
    };
    const handleKeys = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMobileMenu();
        return;
      }
      if (event.key !== "Tab") return;
      const buttons = activeMenu.querySelectorAll("a[href], button:not([disabled])");
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!activeMenu.contains(document.activeElement) ||
          (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      }
    };

    narrow.addEventListener("change", closeOnDesktop);
    document.addEventListener("keydown", handleKeys);
    return () => {
      narrow.removeEventListener("change", closeOnDesktop);
      document.removeEventListener("keydown", handleKeys);
      document.body.style.overflow = previousOverflow;
      if (narrow.matches) trigger?.focus();
    };
  }, [isMobileMenuOpen]);

  useEffect(() => {
    if (!isNotifOpen || isMobileMenuOpen) return;
    const closeOnEscape = (event) => {
      if (event.key !== "Escape") return;
      setIsNotifOpen(false);
      notifButtonRef.current?.focus();
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [isNotifOpen, isMobileMenuOpen]);

  useEffect(() => {
    if (!user || userRole !== "admin") return;

    const fetchNotifications = async () => {
      try {
        const { data, error } = await supabase
          .from("notifications")
          .select("*")
          .eq("user_id", user.id)
          .order("created_at", { ascending: false })
          .limit(50);

        if (error) throw error;

        if (data) {
          setNotifications(data);
          setUnreadCount(data.filter((n) => !n.is_read).length);
        }
      } catch (error) {
        console.error("Помилка завантаження сповіщень:", error);
      }
    };

    fetchNotifications();

    const subscription = supabase
      .channel("admin_notifications")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        () => {
          fetchNotifications();
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(subscription);
    };
  }, [user, userRole]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (notifRef.current && !notifRef.current.contains(event.target)) {
        setIsNotifOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const markAsRead = async (id, link) => {
    try {
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("id", id);

      if (error) throw error;

      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
      );
      setUnreadCount((prev) => Math.max(0, prev - 1));
      setIsNotifOpen(false);
      closeMobileMenu();
      if (link) navigate(link);
    } catch (error) {
      console.error("Помилка при оновленні сповіщення:", error);
    }
  };

  const markAllAsRead = async () => {
    try {
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", user.id);

      if (error) throw error;

      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadCount(0);
    } catch (error) {
      console.error("Помилка при оновленні всіх сповіщень:", error);
    }
  };

  const workerPortal = /^\/worker-(portal|view)(?:\/|$)/.test(location.pathname);

  return (
    <header className={workerPortal ? styles.header + " " + styles.workerHeader : styles.header}>
      <Link to="/" className={styles.logoLink} onClick={closeMobileMenu}>
        <img
          src="/Flooring.Boss.svg"
          alt="Flooring Boss Logo"
          className={styles.logo}
        />
        {((userRole === "worker" && workerPortal) || location.pathname === "/calendar") && <span className={styles.workerBrand} aria-hidden="true">Flooring <span>Boss</span></span>}
      </Link>

      <button
        type="button"
        ref={menuButtonRef}
        className={styles.hamburgerButton}
        aria-expanded={isMobileMenuOpen}
        aria-controls="app-navigation"
        onClick={toggleMobileMenu}
        aria-label="Toggle mobile menu"
      >
        <FaBars />
      </button>

      <nav
        id="app-navigation"
        ref={menuRef}
        aria-label="Основна навігація"
        className={`${styles.nav} ${isMobileMenuOpen ? styles.navMobileOpen : ""}`}
      >
        {isMobileMenuOpen && (
          <div className={styles.mobileMenuHeader}>
            <span className={styles.menuTitle}>Меню</span>
            <button
              type="button"
              ref={closeButtonRef}
              className={styles.closeButton}
              onClick={closeMobileMenu}
              aria-label="Close mobile menu"
            >
              <FaTimes />
            </button>
          </div>
        )}

        {/* === ОНОВЛЕНИЙ ПОРЯДОК МЕНЮ ДЛЯ АДМІНІСТРАТОРА === */}
        {userRole === "admin" && (
          <>
            <Link
              to="/addresses"
              {...navLinkProps("/addresses", ["/address"])}
              onClick={closeMobileMenu}
            >
              <FaProjectDiagram />
              Projects
            </Link>

            <Link
              to="/calendar"
              {...navLinkProps("/calendar")}
              onClick={closeMobileMenu}
            >
              <FaCalendarAlt />
              Calendar
            </Link>

            <Link
              to="/people"
              {...navLinkProps("/people", ["/person", "/inactive-workers", "/worker-view"])}
              onClick={closeMobileMenu}
            >
              <FaUsers />
              People
            </Link>

            <Link
              to="/store-invoices"
              {...navLinkProps("/store-invoices")}
              onClick={closeMobileMenu}
            >
              <FaFileInvoice />
              Store Invoices
            </Link>

            <Link
              to="/builders"
              {...navLinkProps("/builders")}
              onClick={closeMobileMenu}
            >
              <FaBuilding />
              Builders
            </Link>

            <Link
              to="/admin"
              {...navLinkProps("/admin")}
              onClick={closeMobileMenu}
            >
              <FaCog />
              Admin
            </Link>
          </>
        )}

        {userRole === "worker" && (
          <div
            className={styles.portalLabel}
          >
            Особистий кабінет
          </div>
        )}

        <div className={styles.navControls}>
          {userRole === "admin" && (
            <div className={styles.notifContainer} ref={notifRef}>
              <button
                type="button"
                ref={notifButtonRef}
                className={styles.notifButton}
                aria-expanded={isNotifOpen}
                aria-controls={isNotifOpen ? "header-notifications" : undefined}
                onClick={() => setIsNotifOpen((open) => !open)}
                aria-label="Notifications"
              >
                <FaBell />
                <span className={styles.mobileOnlyText}>Сповіщення</span>
                {unreadCount > 0 && (
                  <span className={styles.notifBadge}>{unreadCount}</span>
                )}
              </button>

              {isNotifOpen && (
                <div className={styles.notifDropdown} id="header-notifications">
                  <div className={styles.notifHeader}>
                    <span className={styles.notifTitle}>Сповіщення</span>
                    {unreadCount > 0 && (
                      <button
                        className={styles.markAllBtn}
                        onClick={markAllAsRead}
                      >
                        <FaCheckDouble /> Прочитати все
                      </button>
                    )}
                  </div>
                  <div className={styles.notifList}>
                    {notifications.length === 0 ? (
                      <div className={styles.emptyNotif}>
                        Немає нових сповіщень
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <button
                          type="button"
                          key={n.id}
                          className={`${styles.notifItem} ${
                            !n.is_read ? styles.notifUnread : ""
                          }`}
                          onClick={() => markAsRead(n.id, n.link)}
                        >
                          <div className={styles.notifItemTitleRow}>
                            <span className={styles.notifItemTitle}>
                              {n.title}
                            </span>
                            {!n.is_read && (
                              <span className={styles.unreadDot}></span>
                            )}
                          </div>
                          <span className={styles.notifItemMessage}>{n.message}</span>
                          <span className={styles.notifItemDate}>
                            {new Date(n.created_at).toLocaleString("uk-UA", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          <button onClick={handleLogout} className={styles.logoutButton}>
            <FaSignOutAlt />
            <span className={styles.desktopOnly}>Log Out</span>
            <span className={styles.mobileOnlyText}>Вийти з акаунта</span>
          </button>
        </div>
      </nav>

      {isMobileMenuOpen && <div className={styles.overlay} onClick={closeMobileMenu} aria-hidden="true" />}
    </header>
  );
};

export default Header;
