<template>
  <view class="page">
    <ui-card>
      <text class="lab">反馈类型</text>
      <view class="chips">
        <view
          v-for="t in FEEDBACK_TYPES"
          :key="t.id"
          class="chip"
          :class="{ on: type === t.id }"
          @click="type = t.id"
        >
          <text>{{ t.label }}</text>
        </view>
      </view>

      <text class="lab">反馈内容</text>
      <textarea
        class="area"
        :value="content"
        :maxlength="FEEDBACK_CONTENT_MAX"
        auto-height
        placeholder="说说你遇到的问题或想加的功能…"
        @input="onContent"
      />
      <text class="count">{{ content.length }}/{{ FEEDBACK_CONTENT_MAX }}</text>

      <text class="lab">联系方式（选填）</text>
      <input
        class="contact"
        :value="contact"
        :maxlength="FEEDBACK_CONTACT_MAX"
        placeholder="微信号等，方便回访"
        @input="onContact"
      />
    </ui-card>

    <view class="dock">
      <ui-button
        kind="primary"
        block
        :label="submitting ? '提交中…' : '提交反馈'"
        @click="onSubmit"
      />
    </view>
  </view>
</template>

<script setup lang="ts">
/** 反馈提交：submitting 防连点；catch 不清空表单，用户可改后重试。 */
import { ref } from "vue";
import {
  FEEDBACK_CONTACT_MAX,
  FEEDBACK_CONTENT_MAX,
  FEEDBACK_TYPES,
  validateFeedback,
  type FeedbackTypeId,
} from "@/data/feedback";
import { submitFeedback } from "@/services/feedback";
import { back, toast } from "@/utils/nav";

const type = ref<FeedbackTypeId>("bug");
const content = ref("");
const contact = ref("");
const submitting = ref(false);

function inputValue(event: Event): string {
  const detail = "detail" in event ? event.detail : undefined;
  if (!detail || typeof detail !== "object" || !("value" in detail)) return "";
  return typeof detail.value === "string" ? detail.value : "";
}

function onContent(event: Event) {
  content.value = inputValue(event);
}

function onContact(event: Event) {
  contact.value = inputValue(event);
}

async function onSubmit() {
  if (submitting.value) return;
  const err = validateFeedback({
    type: type.value,
    content: content.value,
    contact: contact.value,
  });
  if (err) {
    toast(err);
    return;
  }
  submitting.value = true;
  try {
    await submitFeedback({
      type: type.value,
      content: content.value,
      contact: contact.value,
    });
    toast("收到，铁子会看");
    setTimeout(() => back(), 400);
  } catch {
    // 失败保留已填内容，仅 toast
    toast("网络异常，稍后再试");
  } finally {
    submitting.value = false;
  }
}
</script>

<style lang="scss" scoped>
.page {
  min-height: 100vh;
  padding: 24rpx 36rpx 160rpx;
  background: #faf9f7;
}
.lab {
  display: block;
  margin: 12rpx 0 12rpx;
  font-size: 24rpx;
  color: #8a857d;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 12rpx;
  margin-bottom: 8rpx;
}
.chip {
  padding: 12rpx 22rpx;
  border-radius: 999rpx;
  border: 1rpx solid rgba(42, 59, 92, 0.18);
  background: #fff;
}
.chip.on {
  background: #2a3b5c;
  border-color: #2a3b5c;
}
.chip text {
  font-size: 24rpx;
  color: #2a3b5c;
}
.chip.on text {
  color: #faf9f7;
}
.area {
  width: 100%;
  min-height: 220rpx;
  padding: 8rpx 0;
  font-size: 28rpx;
  line-height: 1.6;
  color: #23201c;
}
.count {
  display: block;
  margin-bottom: 8rpx;
  text-align: right;
  font-size: 22rpx;
  color: #8a857d;
}
.contact {
  width: 100%;
  padding: 8rpx 0;
  font-size: 28rpx;
  color: #23201c;
}
.dock {
  margin-top: 36rpx;
}
</style>
