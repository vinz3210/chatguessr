<template>
  <transition name="cg-map-vote">
    <div v-if="state" class="cg-map-vote" :class="{ closed: state.phase === 'closed' }">
      <div class="cg-map-vote__header">
        <span v-if="state.phase === 'open'">Vote for the next map</span>
        <span v-else>Next map</span>
        <span v-if="state.phase === 'open'" class="cg-map-vote__timer">{{ remaining }}</span>
        <span v-else class="cg-map-vote__timer">{{ totalVotes }} vote{{ totalVotes === 1 ? '' : 's' }}</span>
      </div>

      <ol class="cg-map-vote__list">
        <li
          v-for="(candidate, index) in state.candidates"
          :key="candidate.number"
          class="cg-map-vote__row"
          :class="{
            winner: state.winner === index,
            loser: state.winner !== null && state.winner !== index
          }"
        >
          <div class="cg-map-vote__bar" :style="{ width: `${share(candidate.votes)}%` }" />
          <span class="cg-map-vote__key">
            <img
              v-if="emoteIds[candidate.emote]"
              :src="emoteUrl(candidate.emote)"
              :alt="candidate.emote"
              :title="candidate.emote"
            />
            <span v-else>{{ candidate.emote }}</span>
            <b>{{ candidate.number }}</b>
          </span>
          <span class="cg-map-vote__name">{{ candidate.name }}</span>
          <span class="cg-map-vote__count">{{ candidate.votes }}</span>
        </li>
      </ol>

      <div v-if="state.phase === 'open'" class="cg-map-vote__hint">
        Type the emote, the number, or !vote 1/2/3
      </div>
    </div>
  </transition>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, shallowRef } from 'vue'

const { chatguessrApi } = window

const state = shallowRef<MapVotingState | null>(null)
const now = shallowRef(Date.now())

// Twitch global emote ids, for showing the emote itself next to its number.
const emoteIds: Record<string, string> = { Kappa: '25', PogChamp: '305954156', CoolCat: '58127' }
const emoteUrl = (emote: string) =>
  `https://static-cdn.jtvnw.net/emoticons/v2/${emoteIds[emote]}/default/dark/2.0`

const totalVotes = computed(
  () => state.value?.candidates.reduce((sum, candidate) => sum + candidate.votes, 0) ?? 0
)
const share = (votes: number) => (totalVotes.value ? (votes / totalVotes.value) * 100 : 0)

const remaining = computed(() => {
  const seconds = Math.max(0, Math.ceil(((state.value?.endsAt ?? 0) - now.value) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})

const clock = setInterval(() => {
  if (state.value?.phase === 'open') now.value = Date.now()
}, 500)
onBeforeUnmount(() => clearInterval(clock))

onBeforeUnmount(
  chatguessrApi.onMapVotingState((next) => {
    now.value = Date.now()
    state.value = next
  })
)
// The page reloads between games; pick up a vote that is already running.
onMounted(async () => {
  state.value = await chatguessrApi.getMapVotingState()
})
</script>

<style scoped>
.cg-map-vote {
  position: fixed;
  left: 50%;
  bottom: 9rem;
  transform: translateX(-50%);
  z-index: 30;
  width: min(26rem, calc(100vw - 2rem));
  padding: 0.75rem;
  border-radius: 0.75rem;
  background: rgba(16, 16, 40, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.15);
  box-shadow: 0 0.5rem 1.5rem rgba(0, 0, 0, 0.4);
  color: #fff;
  font-size: 0.9rem;
  pointer-events: none;
}

.cg-map-vote__header {
  display: flex;
  justify-content: space-between;
  margin-bottom: 0.5rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
}

.cg-map-vote__timer {
  font-variant-numeric: tabular-nums;
  color: #59f3b3;
}

.cg-map-vote__list {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.cg-map-vote__row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.35rem 0.6rem;
  border-radius: 0.5rem;
  background: rgba(255, 255, 255, 0.06);
  overflow: hidden;
  transition: opacity 0.3s;
}

.cg-map-vote__bar {
  position: absolute;
  inset: 0 auto 0 0;
  background: rgba(89, 243, 179, 0.22);
  transition: width 0.4s ease;
}

.cg-map-vote__row.winner {
  outline: 2px solid #59f3b3;
}
.cg-map-vote__row.loser {
  opacity: 0.45;
}

.cg-map-vote__key,
.cg-map-vote__name,
.cg-map-vote__count {
  position: relative;
}

.cg-map-vote__key {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 3.2rem;
}
.cg-map-vote__key img {
  width: 1.6rem;
  height: 1.6rem;
}

.cg-map-vote__name {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.cg-map-vote__count {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.cg-map-vote__hint {
  margin-top: 0.5rem;
  font-size: 0.75rem;
  opacity: 0.7;
  text-align: center;
}

.cg-map-vote-enter-active,
.cg-map-vote-leave-active {
  transition:
    opacity 0.3s,
    transform 0.3s;
}
.cg-map-vote-enter-from,
.cg-map-vote-leave-to {
  opacity: 0;
  transform: translateX(-50%) translateY(1rem);
}
</style>
