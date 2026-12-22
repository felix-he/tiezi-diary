<template>
  <view
    class="btn"
    :class="[`is-${kind}`, { 'is-block': block, 'is-burst': bursting }]"
    @click="onTap"
  >
    <view v-if="kind === 'glow'" class="shimmer" />
    <view v-if="bursting" class="spark s1" />
    <view v-if="bursting" class="spark s2" />
    <view v-if="bursting" class="spark s3" />
    <text class="label">{{ label }}</text>
  </view>
</template>

<script lang="ts">
export default {
  options: {
    virtualHost: true,
    styleIsolation: "apply-shared",
  },
};
</script>

<script setup lang="ts">
import { ref } from "vue";

const props = withDefaults(
  defineProps<{
    label: string;
    kind?: "glow" | "primary" | "ghost" | "text";
    block?: boolean;
  }>(),
  { kind: "primary", block: false }
);

const emit = defineEmits<{ click: [] }>();
const bursting = ref(false);
let timer: ReturnType<typeof setTimeout> | null = null;

function onTap() {
  if (props.kind === "glow") {
    bursting.value = false;
    bursting.value = true;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      bursting.value = false;
    }, 520);
  }
  emit("click");
}
</script>

<style lang="scss" scoped>
.btn {
  position: relative;
  overflow: hidden;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 88rpx;
  padding: 0 36rpx;
  border-radius: 999rpx;
}
.btn.is-block {
  display: flex;
  width: 100%;
  box-sizing: border-box;
}
.label {
  position: relative;
  z-index: 1;
  font-size: 30rpx;
  font-weight: 600;
}
.is-primary {
  background: #2A3B5C;
}
.is-primary .label {
  color: #faf9f7;
}
.is-glow {
  background: linear-gradient(135deg, #334C6E 0%, #2A3B5C 70%);
  animation: breathe 2.8s ease-in-out infinite;
}
.is-glow .label {
  color: #faf9f7;
  letter-spacing: 2rpx;
}
.shimmer {
  position: absolute;
  top: 0;
  left: -50%;
  width: 46%;
  height: 100%;
  background: linear-gradient(90deg, transparent, rgba(255, 255, 255, 0.18), transparent);
  animation: slide 2.8s ease-in-out infinite;
}
.is-ghost {
  background: transparent;
  border: 2rpx solid rgba(42, 59, 92, 0.25);
}
.is-ghost .label {
  color: #2A3B5C;
}
.is-text {
  min-height: 64rpx;
  padding: 0 12rpx;
  background: transparent;
}
.is-text .label {
  color: #8a857d;
  font-size: 24rpx;
  font-weight: 400;
}
.spark {
  position: absolute;
  width: 12rpx;
  height: 12rpx;
  border-radius: 50%;
  background: #d9824b;
  opacity: 0;
}
.is-burst .s1 {
  animation: pop 0.5s ease-out forwards;
  left: 22%;
  top: 18%;
}
.is-burst .s2 {
  animation: pop 0.5s ease-out 0.05s forwards;
  left: 70%;
  top: 22%;
}
.is-burst .s3 {
  animation: pop 0.5s ease-out 0.08s forwards;
  left: 48%;
  top: 8%;
}

@keyframes slide {
  to {
    transform: translateX(280%);
  }
}
@keyframes breathe {
  0%,
  100% {
    box-shadow: 0 12rpx 36rpx rgba(42, 59, 92, 0.24);
  }
  50% {
    box-shadow: 0 16rpx 48rpx rgba(217, 130, 75, 0.28);
  }
}
@keyframes pop {
  0% {
    opacity: 1;
    transform: scale(0.4);
  }
  100% {
    opacity: 0;
    transform: scale(2.2) translateY(-24rpx);
  }
}
</style>
