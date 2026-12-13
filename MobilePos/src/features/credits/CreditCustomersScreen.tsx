import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  StyleSheet,
  TextInput,
  ActivityIndicator,
  RefreshControl,
  Modal,
  Platform,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { StatusBar } from 'expo-status-bar';
import { useBranch } from '../branches/BranchContext';
import { supabase } from '@/lib/supabaseClient';
import { colors } from '@/constants/colors';
import { fonts } from '@/constants/fonts';
import AppBackground from '@/components/AppBackground';
import LoadErrorBanner, { describeLoadError } from '@/components/LoadErrorBanner';
import {
  creditCustomersApi,
  type CreditCustomerSummary,
  type CreditCustomersOverview,
} from './creditCustomersApi';

type CreditFilter = 'all' | 'due' | 'over_limit' | 'settled';
type ModalTab = 'all' | 'orders' | 'payments';

function formatRs(value: number): string {
  return `Rs. ${Number(value || 0).toLocaleString('en-LK', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-LK', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export default function CreditCustomersScreen() {
  const router = useRouter();
  const { currentBranch } = useBranch();
  const branchId = currentBranch?.id ?? '';

  const [overview, setOverview] = useState<CreditCustomersOverview>({
    customers: [],
    totalOutstanding: 0,
    totalCreditIssued: 0,
    totalCollected: 0,
    debtorsCount: 0,
    overLimitCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<CreditFilter>('all');
  const [selectedCustomer, setSelectedCustomer] = useState<CreditCustomerSummary | null>(null);
  const [modalTab, setModalTab] = useState<ModalTab>('all');

  const applyOverview = useCallback((data: CreditCustomersOverview) => {
    setOverview(data);
    setLoadError(null);
    setSelectedCustomer((prev) => {
      if (!prev) return null;
      return data.customers.find((c) => c.id === prev.id) ?? null;
    });
    setLoading(false);
    setRefreshing(false);
  }, []);

  const fetchData = useCallback(() => {
    if (!branchId) return;
    creditCustomersApi
      .getOverview(branchId)
      .then(applyOverview)
      .catch((err) => {
        setLoadError(describeLoadError(err));
        setLoading(false);
        setRefreshing(false);
      });
  }, [branchId, applyOverview]);

  useEffect(() => {
    if (!branchId) return;
    let cancelled = false;
    creditCustomersApi
      .getOverview(branchId)
      .then((data) => {
        if (!cancelled) applyOverview(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(describeLoadError(err));
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [branchId, applyOverview]);

  // Live updates when credit orders, customers, or customer payments change
  useEffect(() => {
    if (!branchId) return;
    const channel = supabase
      .channel(`rt-credit-customers-${branchId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'customers', filter: `shop_id=eq.${branchId}` },
        () => fetchData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: `shop_id=eq.${branchId}` },
        () => fetchData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'customer_payments', filter: `shop_id=eq.${branchId}` },
        () => fetchData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [branchId, fetchData]);

  const onRefresh = useCallback(() => {
    setRefreshing(true);
    fetchData();
  }, [fetchData]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return overview.customers.filter((c) => {
      if (filter === 'due' && c.balance <= 0) return false;
      if (filter === 'over_limit' && !c.isOverLimit) return false;
      if (filter === 'settled' && c.balance > 0) return false;

      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q) ||
        (c.nic ?? '').toLowerCase().includes(q) ||
        (c.address ?? '').toLowerCase().includes(q)
      );
    });
  }, [overview.customers, search, filter]);

  const openCustomerModal = (customer: CreditCustomerSummary) => {
    setSelectedCustomer(customer);
    setModalTab('all');
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <StatusBar style="dark" />
      <AppBackground />

      {/* Top Header */}
      <View style={styles.header}>
        <TouchableOpacity
          style={styles.backBtn}
          onPress={() => router.back()}
          activeOpacity={0.75}
        >
          <Ionicons name="arrow-back" size={20} color={colors.textPrimary} />
        </TouchableOpacity>

        <View style={styles.headerTitleCol}>
          <Text style={styles.headerTitle}>Credit Customers</Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            {currentBranch?.name ?? 'Active Branch'} • ණය ගනුදෙනුකරුවන්
          </Text>
        </View>

        <TouchableOpacity
          style={styles.refreshBtn}
          onPress={onRefresh}
          activeOpacity={0.75}
        >
          <Ionicons name="refresh" size={18} color={colors.primary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[colors.primary]}
            tintColor={colors.primary}
          />
        }
      >
        <LoadErrorBanner message={loadError} onRetry={fetchData} />

        {/* Executive Credit Summary Hero Card */}
        <LinearGradient
          colors={['#043F20', '#08582C', '#0E733B']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}
        >
          <View style={styles.heroTopRow}>
            <Text style={styles.heroOverline}>TOTAL OUTSTANDING CREDIT</Text>
            <View style={styles.heroPill}>
              <Ionicons name="people" size={12} color="#6EE7B7" />
              <Text style={styles.heroPillText}>
                {overview.debtorsCount} Due
              </Text>
            </View>
          </View>

          <Text style={styles.heroAmount}>
            {loading ? '...' : formatRs(overview.totalOutstanding)}
          </Text>

          <View style={styles.heroDivider} />

          <View style={styles.heroStatsRow}>
            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel}>Total Credit</Text>
              <Text style={styles.heroStatValue}>
                {loading ? '...' : formatRs(overview.totalCreditIssued)}
              </Text>
            </View>

            <View style={styles.heroStatSeparator} />

            <View style={styles.heroStatItem}>
              <Text style={styles.heroStatLabel}>Total Paid</Text>
              <Text style={[styles.heroStatValue, { color: '#6EE7B7' }]}>
                {loading ? '...' : formatRs(overview.totalCollected)}
              </Text>
            </View>
          </View>
        </LinearGradient>

        {/* Search Input */}
        <View style={styles.searchBox}>
          <Ionicons name="search-outline" size={18} color={colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search customer name, phone, or NIC..."
            placeholderTextColor={colors.textMuted}
            value={search}
            onChangeText={setSearch}
          />
          {search.length > 0 && (
            <TouchableOpacity
              onPress={() => setSearch('')}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Ionicons name="close-circle" size={18} color={colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>

        {/* Filter Chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {(
            [
              { id: 'all', label: `All (${overview.customers.length})` },
              { id: 'due', label: `Due (${overview.debtorsCount})` },
              { id: 'over_limit', label: `Over Limit (${overview.overLimitCount})` },
              {
                id: 'settled',
                label: `Settled (${overview.customers.length - overview.debtorsCount})`,
              },
            ] as { id: CreditFilter; label: string }[]
          ).map((chip) => {
            const active = filter === chip.id;
            return (
              <TouchableOpacity
                key={chip.id}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setFilter(chip.id)}
                activeOpacity={0.8}
              >
                <Text style={[styles.filterChipText, active && styles.filterChipTextActive]}>
                  {chip.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* Customers List */}
        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={colors.primary} />
            <Text style={styles.loadingText}>Loading credit customers...</Text>
          </View>
        ) : filteredCustomers.length === 0 ? (
          <View style={styles.emptyCard}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="people-outline" size={28} color={colors.primary} />
            </View>
            <Text style={styles.emptyTitle}>No credit customers found</Text>
            <Text style={styles.emptySub}>
              {search.trim()
                ? 'Try a different search keyword or filter.'
                : 'Credit customers and their balances from the POS will appear here.'}
            </Text>
          </View>
        ) : (
          <View style={styles.listGap}>
            {filteredCustomers.map((customer) => {
              const limitRatio =
                customer.creditLimit > 0
                  ? Math.min(1, customer.balance / customer.creditLimit)
                  : 0;

              return (
                <TouchableOpacity
                  key={customer.id}
                  style={styles.customerCard}
                  onPress={() => openCustomerModal(customer)}
                  activeOpacity={0.82}
                >
                  <View style={styles.cardTopRow}>
                    <View
                      style={[
                        styles.avatar,
                        customer.isOverLimit
                          ? styles.avatarDanger
                          : customer.balance > 0
                            ? styles.avatarWarning
                            : styles.avatarSuccess,
                      ]}
                    >
                      <Text
                        style={[
                          styles.avatarText,
                          customer.isOverLimit
                            ? { color: '#B91C1C' }
                            : customer.balance > 0
                              ? { color: '#B45309' }
                              : { color: '#065F46' },
                        ]}
                      >
                        {getInitials(customer.name)}
                      </Text>
                    </View>

                    <View style={styles.cardInfoCol}>
                      <View style={styles.nameBadgeRow}>
                        <Text style={styles.customerName} numberOfLines={1}>
                          {customer.name}
                        </Text>
                        {customer.isOverLimit ? (
                          <View style={[styles.statusBadge, styles.statusBadgeDanger]}>
                            <Text style={[styles.statusBadgeText, { color: '#B91C1C' }]}>
                              Over Limit
                            </Text>
                          </View>
                        ) : customer.balance > 0 ? (
                          <View style={[styles.statusBadge, styles.statusBadgeWarning]}>
                            <Text style={[styles.statusBadgeText, { color: '#B45309' }]}>
                              Due
                            </Text>
                          </View>
                        ) : (
                          <View style={[styles.statusBadge, styles.statusBadgeSuccess]}>
                            <Text style={[styles.statusBadgeText, { color: '#15803D' }]}>
                              Settled
                            </Text>
                          </View>
                        )}
                      </View>

                      <Text style={styles.customerMeta} numberOfLines={1}>
                        {customer.phone
                          ? customer.phone
                          : customer.nic
                            ? `NIC: ${customer.nic}`
                            : `${customer.orderCount} credit order${customer.orderCount === 1 ? '' : 's'}`}
                      </Text>
                    </View>

                    <View style={styles.balanceCol}>
                      <Text style={styles.balanceLabel}>Balance</Text>
                      <Text
                        style={[
                          styles.balanceAmount,
                          customer.balance > 0
                            ? { color: customer.isOverLimit ? '#DC2626' : '#D97706' }
                            : { color: '#16A34A' },
                        ]}
                      >
                        {formatRs(customer.balance)}
                      </Text>
                    </View>
                  </View>

                  {/* Credit Limit Bar */}
                  {customer.creditLimit > 0 && (
                    <View style={styles.limitSection}>
                      <View style={styles.limitRow}>
                        <Text style={styles.limitText}>
                          Credit Limit: {formatRs(customer.creditLimit)}
                        </Text>
                        <Text style={styles.limitPct}>
                          {Math.round((customer.balance / customer.creditLimit) * 100)}%
                        </Text>
                      </View>
                      <View style={styles.limitTrack}>
                        <View
                          style={[
                            styles.limitFill,
                            {
                              width: `${Math.round(limitRatio * 100)}%`,
                              backgroundColor: customer.isOverLimit
                                ? '#DC2626'
                                : limitRatio > 0.75
                                  ? '#D97706'
                                  : '#059669',
                            },
                          ]}
                        />
                      </View>
                    </View>
                  )}

                  {/* Bottom Summary Strip */}
                  <View style={styles.cardFooter}>
                    <Text style={styles.footerItem}>
                      Credit: <Text style={styles.footerStrong}>{formatRs(customer.totalCredit)}</Text>
                    </Text>
                    <Text style={styles.footerItem}>
                      Paid: <Text style={[styles.footerStrong, { color: '#059669' }]}>{formatRs(customer.totalPaid)}</Text>
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
      </ScrollView>

      {/* Customer Detail Modal */}
      <Modal
        visible={Boolean(selectedCustomer)}
        animationType="slide"
        transparent
        onRequestClose={() => setSelectedCustomer(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            {selectedCustomer && (
              <>
                <View style={styles.modalHeader}>
                  <View style={styles.modalHeaderLeft}>
                    <View style={[styles.avatar, styles.avatarSuccess]}>
                      <Text style={[styles.avatarText, { color: '#065F46' }]}>
                        {getInitials(selectedCustomer.name)}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.modalTitle} numberOfLines={1}>
                        {selectedCustomer.name}
                      </Text>
                      <Text style={styles.modalSub} numberOfLines={1}>
                        {selectedCustomer.phone || selectedCustomer.nic || 'Credit Customer'}
                      </Text>
                    </View>
                  </View>

                  <TouchableOpacity
                    style={styles.modalCloseBtn}
                    onPress={() => setSelectedCustomer(null)}
                  >
                    <Ionicons name="close" size={20} color={colors.textPrimary} />
                  </TouchableOpacity>
                </View>

                <ScrollView
                  showsVerticalScrollIndicator={false}
                  contentContainerStyle={styles.modalBody}
                >
                  {/* Contact / Profile Info */}
                  {(selectedCustomer.phone ||
                    selectedCustomer.nic ||
                    selectedCustomer.address ||
                    selectedCustomer.notes ||
                    selectedCustomer.creditLimit > 0) && (
                    <View style={styles.infoBox}>
                      {selectedCustomer.phone && (
                        <View style={styles.infoRow}>
                          <Ionicons name="call-outline" size={15} color={colors.primary} />
                          <Text style={styles.infoText}>{selectedCustomer.phone}</Text>
                        </View>
                      )}
                      {selectedCustomer.nic && (
                        <View style={styles.infoRow}>
                          <Ionicons name="card-outline" size={15} color={colors.primary} />
                          <Text style={styles.infoText}>NIC: {selectedCustomer.nic}</Text>
                        </View>
                      )}
                      {selectedCustomer.address && (
                        <View style={styles.infoRow}>
                          <Ionicons name="location-outline" size={15} color={colors.primary} />
                          <Text style={styles.infoText}>{selectedCustomer.address}</Text>
                        </View>
                      )}
                      {selectedCustomer.creditLimit > 0 && (
                        <View style={styles.infoRow}>
                          <Ionicons name="shield-checkmark-outline" size={15} color={colors.primary} />
                          <Text style={styles.infoText}>
                            Credit Limit: {formatRs(selectedCustomer.creditLimit)}
                          </Text>
                        </View>
                      )}
                      {selectedCustomer.notes && (
                        <View style={styles.infoRow}>
                          <Ionicons name="document-text-outline" size={15} color={colors.primary} />
                          <Text style={styles.infoText}>{selectedCustomer.notes}</Text>
                        </View>
                      )}
                    </View>
                  )}

                  {/* 3 Balance Summary Cards */}
                  <View style={styles.summaryRow}>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>Total Credit</Text>
                      <Text style={styles.summaryTileValue}>
                        {formatRs(selectedCustomer.totalCredit)}
                      </Text>
                    </View>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>Total Paid</Text>
                      <Text style={[styles.summaryTileValue, { color: '#059669' }]}>
                        {formatRs(selectedCustomer.totalPaid)}
                      </Text>
                    </View>
                    <View style={styles.summaryTile}>
                      <Text style={styles.summaryTileLabel}>Balance</Text>
                      <Text
                        style={[
                          styles.summaryTileValue,
                          {
                            color:
                              selectedCustomer.balance > 0 ? '#DC2626' : '#059669',
                          },
                        ]}
                      >
                        {formatRs(selectedCustomer.balance)}
                      </Text>
                    </View>
                  </View>

                  {/* Modal Tabs */}
                  <View style={styles.modalTabBar}>
                    {(
                      [
                        { id: 'all', label: `All (${selectedCustomer.ledger.length})` },
                        { id: 'orders', label: `Orders (${selectedCustomer.orderCount})` },
                        { id: 'payments', label: `Payments (${selectedCustomer.paymentCount})` },
                      ] as { id: ModalTab; label: string }[]
                    ).map((t) => {
                      const active = modalTab === t.id;
                      return (
                        <TouchableOpacity
                          key={t.id}
                          style={[styles.modalTabBtn, active && styles.modalTabBtnActive]}
                          onPress={() => setModalTab(t.id)}
                        >
                          <Text
                            style={[
                              styles.modalTabText,
                              active && styles.modalTabTextActive,
                            ]}
                          >
                            {t.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  {/* Ledger Entries */}
                  {(() => {
                    const items =
                      modalTab === 'all'
                        ? selectedCustomer.ledger
                        : modalTab === 'orders'
                          ? selectedCustomer.ledger.filter((e) => e.type === 'credit')
                          : selectedCustomer.ledger.filter((e) => e.type === 'payment');

                    if (items.length === 0) {
                      return (
                        <View style={styles.noHistoryBox}>
                          <Text style={styles.noHistoryText}>No records in this category.</Text>
                        </View>
                      );
                    }

                    return (
                      <View style={styles.ledgerList}>
                        {items.map((item) => {
                          const isCredit = item.type === 'credit';
                          return (
                            <View key={item.id} style={styles.ledgerRow}>
                              <View
                                style={[
                                  styles.ledgerIcon,
                                  {
                                    backgroundColor: isCredit ? '#FEF2F2' : '#ECFDF5',
                                  },
                                ]}
                              >
                                <Ionicons
                                  name={isCredit ? 'receipt-outline' : 'checkmark-circle-outline'}
                                  size={18}
                                  color={isCredit ? '#DC2626' : '#059669'}
                                />
                              </View>
                              <View style={{ flex: 1 }}>
                                <Text style={styles.ledgerTitle} numberOfLines={1}>
                                  {item.title}
                                </Text>
                                <Text style={styles.ledgerSub} numberOfLines={1}>
                                  {item.subtitle} • {formatDateTime(item.date)}
                                </Text>
                              </View>
                              <Text
                                style={[
                                  styles.ledgerAmt,
                                  { color: isCredit ? '#DC2626' : '#059669' },
                                ]}
                              >
                                {isCredit ? '+' : '-'}
                                {formatRs(item.amount)}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    );
                  })()}
                </ScrollView>
              </>
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 12,
    gap: 12,
  },
  backBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitleCol: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 19,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  headerSubtitle: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginTop: 1,
  },
  refreshBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.primarySurface,
    borderWidth: 1,
    borderColor: colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 32,
  },
  heroCard: {
    borderRadius: 22,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#043A1D',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.18,
    shadowRadius: 12,
    elevation: 4,
  },
  heroTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  heroOverline: {
    fontSize: 11,
    fontFamily: fonts.bold,
    color: '#A7F3D0',
    letterSpacing: 0.8,
  },
  heroPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  heroPillText: {
    fontSize: 11.5,
    fontFamily: fonts.semiBold,
    color: '#FFFFFF',
  },
  heroAmount: {
    fontSize: 30,
    fontFamily: fonts.extraBold,
    color: '#FFFFFF',
    letterSpacing: -0.5,
  },
  heroDivider: {
    height: 1,
    backgroundColor: 'rgba(255,255,255,0.16)',
    marginVertical: 14,
  },
  heroStatsRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heroStatItem: {
    flex: 1,
  },
  heroStatSeparator: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255,255,255,0.16)',
    marginHorizontal: 14,
  },
  heroStatLabel: {
    fontSize: 11,
    fontFamily: fonts.medium,
    color: '#D1FAE5',
    marginBottom: 2,
  },
  heroStatValue: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: '#FFFFFF',
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 46,
    gap: 10,
    marginBottom: 12,
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
  },
  filterRow: {
    gap: 8,
    paddingBottom: 14,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: colors.border,
  },
  filterChipActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  filterChipText: {
    fontSize: 12.5,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
  },
  filterChipTextActive: {
    color: '#FFFFFF',
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    gap: 12,
  },
  loadingText: {
    fontSize: 13.5,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: colors.primarySurface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 16,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  listGap: {
    gap: 12,
  },
  customerCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarDanger: {
    backgroundColor: '#FEE2E2',
  },
  avatarWarning: {
    backgroundColor: '#FEF3C7',
  },
  avatarSuccess: {
    backgroundColor: '#DCFCE7',
  },
  avatarText: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
  cardInfoCol: {
    flex: 1,
  },
  nameBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  customerName: {
    fontSize: 15,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
    maxWidth: '65%',
  },
  statusBadge: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  statusBadgeDanger: {
    backgroundColor: '#FEE2E2',
  },
  statusBadgeWarning: {
    backgroundColor: '#FEF3C7',
  },
  statusBadgeSuccess: {
    backgroundColor: '#DCFCE7',
  },
  statusBadgeText: {
    fontSize: 10.5,
    fontFamily: fonts.bold,
  },
  customerMeta: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginTop: 2,
  },
  balanceCol: {
    alignItems: 'flex-end',
  },
  balanceLabel: {
    fontSize: 10.5,
    fontFamily: fonts.medium,
    color: colors.textMuted,
  },
  balanceAmount: {
    fontSize: 15,
    fontFamily: fonts.bold,
  },
  limitSection: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  limitRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  limitText: {
    fontSize: 11.5,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  limitPct: {
    fontSize: 11.5,
    fontFamily: fonts.bold,
    color: colors.textSecondary,
  },
  limitTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: '#E2E8F0',
    overflow: 'hidden',
  },
  limitFill: {
    height: '100%',
    borderRadius: 3,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  footerItem: {
    fontSize: 12,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  footerStrong: {
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },

  // Modal styles
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '86%',
    paddingBottom: Platform.OS === 'ios' ? 28 : 18,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingTop: 18,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
    marginRight: 12,
  },
  modalTitle: {
    fontSize: 17,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  modalSub: {
    fontSize: 12.5,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
  },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    padding: 20,
    gap: 14,
  },
  infoBox: {
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    gap: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textPrimary,
    flex: 1,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  summaryTile: {
    flex: 1,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  summaryTileLabel: {
    fontSize: 10.5,
    fontFamily: fonts.medium,
    color: colors.textSecondary,
    marginBottom: 3,
  },
  summaryTileValue: {
    fontSize: 13,
    fontFamily: fonts.bold,
    color: colors.textPrimary,
  },
  modalTabBar: {
    flexDirection: 'row',
    backgroundColor: '#F1F5F9',
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  modalTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
  },
  modalTabBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 2,
    elevation: 1,
  },
  modalTabText: {
    fontSize: 12,
    fontFamily: fonts.semiBold,
    color: colors.textSecondary,
  },
  modalTabTextActive: {
    color: colors.primary,
  },
  noHistoryBox: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  noHistoryText: {
    fontSize: 13,
    fontFamily: fonts.medium,
    color: colors.textMuted,
  },
  ledgerList: {
    gap: 10,
  },
  ledgerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#EDF2F7',
  },
  ledgerIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ledgerTitle: {
    fontSize: 13.5,
    fontFamily: fonts.semiBold,
    color: colors.textPrimary,
  },
  ledgerSub: {
    fontSize: 11.5,
    fontFamily: fonts.regular,
    color: colors.textSecondary,
    marginTop: 2,
  },
  ledgerAmt: {
    fontSize: 13.5,
    fontFamily: fonts.bold,
  },
});
